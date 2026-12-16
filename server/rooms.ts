// Room and player bookkeeping. Pure logic with no sockets, so it can be unit-tested.
import { randomBytes, randomUUID } from 'node:crypto';
import * as G from './game.ts';
import {
  MASK_MAX_CHARS, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, PLAYER_COLORS, type Debuffs, type Phase, type Power, type RoomState,
} from '../shared/protocol.ts';

const MASK_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

// No I or O: they're easy to confuse with 1 and 0 when typing the code on a phone.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** An error whose message is safe to show to the player. */
export class RoomError extends Error {}

export interface Player {
  id: string;
  token: string;
  name: string;
  color: string;
  connected: boolean;
  socketId?: string;
  /** Face photo (data URL). Kept in memory only, and gone with the room. */
  mask?: string;
  ready: boolean;
}

export interface Room {
  code: string;
  tvToken: string;
  tvSocketId?: string;
  phase: Phase;
  players: Player[];
  lastActivity: number;
  game?: G.Game;
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}

export function cleanCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export class Rooms {
  private rooms = new Map<string, Room>();

  /** Every player throws a random Power Play each question, until the pick screen exists (dev turns it on). */
  randomPowers = false;
  /** Dev only: random powers drawn only from these (all when empty). */
  powerPool: Power[] = [];
  constructor(private now: () => number = Date.now) {}

  create(): Room {
    let code: string;
    do {
      code = Array.from(randomBytes(4), b => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
    } while (this.rooms.has(code));
    const room: Room = { code, tvToken: randomUUID(), phase: 'lobby', players: [], lastActivity: this.now() };
    this.rooms.set(code, room);
    return room;
  }

  /** Every room (the dev routes pick the only running game when no code is given). */
  all(): Room[] { return [...this.rooms.values()]; }

  get(code: string): Room | undefined {
    return this.rooms.get(cleanCode(code));
  }

  private require(code: unknown): Room {
    const room = this.rooms.get(cleanCode(code));
    if (!room) throw new RoomError('No game with that code.');
    room.lastActivity = this.now();
    return room;
  }

  resumeTv(code: unknown, tvToken: unknown): Room {
    const room = this.require(code);
    if (tvToken !== room.tvToken) throw new RoomError('That screen no longer owns this game.');
    return room;
  }

  /**
   * Adds a player, or reconnects one. A matching token always reconnects. Failing that, a disconnected
   * player's name can be reclaimed, which covers a phone that lost its tab.
   */
  join(code: unknown, rawName: unknown, token?: unknown): { room: Room; player: Player } {
    const room = this.require(code);
    const byToken = typeof token === 'string' ? room.players.find(p => p.token === token) : undefined;
    if (byToken) {
      byToken.connected = true;
      return { room, player: byToken };
    }

    const name = cleanName(rawName);
    if (!name) throw new RoomError('Pick a name first.');
    const sameName = room.players.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (sameName) {
      if (sameName.connected) throw new RoomError('That name is taken.');
      sameName.connected = true;
      return { room, player: sameName };
    }

    if (room.phase !== 'lobby') throw new RoomError('This game has already started.');
    if (room.players.length >= MAX_PLAYERS) throw new RoomError(`The game is full (${MAX_PLAYERS} players).`);

    const used = new Set(room.players.map(p => p.color));
    const color = PLAYER_COLORS.find(c => !used.has(c)) ?? PLAYER_COLORS[0];
    const player: Player = { id: randomUUID(), token: randomUUID(), name, color, connected: true, ready: false };
    room.players.push(player);
    return { room, player };
  }

  private player(room: Room, playerId: string): Player {
    const player = room.players.find(p => p.id === playerId);
    if (!player) throw new RoomError('You are not in this game.');
    return player;
  }

  /** A locked-in player's look is final until they unlock, so the host's "everyone's ready" stays true. */
  private changeable(room: Room, playerId: string): Player {
    const player = this.player(room, playerId);
    if (player.ready) throw new RoomError('Unlock first to change your look.');
    return player;
  }

  setColor(room: Room, playerId: string, color: unknown): void {
    if (typeof color !== 'string' || !(PLAYER_COLORS as readonly string[]).includes(color)) {
      throw new RoomError('Unknown colour.');
    }
    const player = this.changeable(room, playerId);
    if (room.players.some(p => p !== player && p.color === color)) throw new RoomError('Someone already has that colour.');
    player.color = color;
  }

  setReady(room: Room, playerId: string, ready: unknown): void {
    if (typeof ready !== 'boolean') throw new RoomError('Something went wrong.');
    const player = this.player(room, playerId);
    if (ready && !player.mask) throw new RoomError('Add your face first.');
    if (room.phase !== 'lobby') throw new RoomError('The game has already started.');
    player.ready = ready;
  }

  setMask(room: Room, playerId: string, dataUrl: unknown): void {
    const player = this.changeable(room, playerId);
    if (dataUrl === null) { delete player.mask; return; }
    if (typeof dataUrl !== 'string' || dataUrl.length > MASK_MAX_CHARS || !MASK_DATA_URL.test(dataUrl)) {
      throw new RoomError('That photo could not be used. Try another one.');
    }
    player.mask = dataUrl;
  }

  /** Throws if the host can't start yet. Checked before fetching questions, and again when they arrive. */
  checkStart(room: Room): void {
    if (room.phase !== 'lobby') throw new RoomError('The game has already started.');
    const online = room.players.filter(p => p.connected);
    if (online.length < MIN_PLAYERS) throw new RoomError(`Need at least ${MIN_PLAYERS} players.`);
    const waiting = online.filter(p => !p.ready).map(p => p.name);
    if (waiting.length) throw new RoomError(`Waiting for ${waiting.join(', ')} to lock in.`);
  }

  start(room: Room, questions: G.Question[]): void {
    this.checkStart(room);
    if (!questions.length) throw new RoomError('No questions to play.');
    room.phase = 'playing';
    room.game = G.newGame(questions, room.players.map(p => p.id), this.now(), { randomPowers: this.randomPowers, powerPool: this.powerPool });
  }

  answer(room: Room, playerId: string, index: unknown, choice: unknown): void {
    if (room.phase !== 'playing' || !room.game) throw new RoomError('Too late!');
    const error = G.answer(room.game, this.player(room, playerId).id, index, choice, this.now());
    if (error) throw new RoomError(error);
    this.closeIfAllIn(room);
  }

  /** Ends the answer window once everyone connected has answered (also call it when someone drops). */
  closeIfAllIn(room: Room): boolean {
    if (room.phase !== 'playing' || !room.game) return false;
    return G.closeIfAllIn(room.game, room.players.filter(p => p.connected).map(p => p.id), this.now());
  }

  /** Advances the game when its step is over. Returns true if anything changed. */
  tick(room: Room): boolean {
    if (room.phase !== 'playing' || !room.game) return false;
    const r = G.tick(room.game, this.now(), room.players.filter(p => p.connected).map(p => p.id));
    if (r === 'over') room.phase = 'over';
    if (r === 'moved') this.closeIfAllIn(room); // nobody left to wait for (e.g. everyone dropped but one)
    return !!r;
  }

  /** Debuffs for a player (by id or name, any case) on their next question. Dev route only, until Power Plays. */
  giveDebuffs(room: Room, who: string, give: Debuffs): { player: string; next: Debuffs } {
    if (room.phase !== 'playing' || !room.game) throw new RoomError('No game running.');
    const p = room.players.find(p => p.id === who || p.name.toLowerCase() === who.trim().toLowerCase());
    if (!p) throw new RoomError(`No player called ${who}.`);
    return { player: p.name, next: G.giveDebuffs(room.game, p.id, give) };
  }

  /** Back to the lobby with the same players, still locked in, so the host can start again at once. */
  again(room: Room): void {
    if (room.phase !== 'over') throw new RoomError('The game is still running.');
    room.phase = 'lobby';
    delete room.game;
  }

  /** Each player's own answer to the current question (a reloaded phone needs it). */
  mine(room: Room, playerId: string): { index: number; choice: number | null } | undefined {
    if (!room.game) return;
    return { index: room.game.index, choice: room.game.answers.get(playerId)?.choice ?? null };
  }

  publicState(room: Room, joinUrl: string): RoomState {
    return {
      code: room.code,
      phase: room.phase,
      joinUrl,
      players: room.players.map(({ id, name, color, connected, mask, ready }) =>
        ({ id, name, color, connected, hasMask: !!mask, ready })),
      ...(room.game && { game: G.view(room.game, this.now()) }),
    };
  }

  /** Drops rooms that nobody has touched for `maxIdleMs` and that have no TV and no connected players. */
  sweep(maxIdleMs: number): string[] {
    const removed: string[] = [];
    for (const room of this.rooms.values()) {
      const empty = !room.tvSocketId && room.players.every(p => !p.connected);
      if (empty && this.now() - room.lastActivity > maxIdleMs) {
        this.rooms.delete(room.code);
        removed.push(room.code);
      }
    }
    return removed;
  }
}
