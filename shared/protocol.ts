// Messages between the server, the TV page and the phone pages.
// The server is the referee: clients send intents, and the server answers and broadcasts room state.

export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = 2;
export const NAME_MAX = 16;
/** Face masks are small JPEG data URLs (a 320 px square is ~40 kB). This cap leaves headroom and blocks abuse. */
export const MASK_MAX_CHARS = 300_000;
export const MASK_SIZE = 320;
export const PLAYER_COLORS = [
  '#e8553d', '#f2a33a', '#f5d547', '#5cc46b', '#3fb5c9', '#4f7be8', '#9a62e0', '#e85fa8',
] as const;

export type Phase = 'lobby' | 'playing' | 'over';

// Timings are placeholders (see DESIGN.md); they get tuned in playtests.
export const QUESTIONS_PER_GAME = 9;
export const ANSWER_MS = 20_000;
/** Everyone walks to their arena, then the right one lights up. */
export const REVEAL_MS = 5_500;
export const TALLY_MS = 4_000;
/**
 * The box toss before a question (DESIGN.md, Debuffs: box delivery), in a close-up on the players: the boxes land in
 * front of their owners, get thrown one after another onto their targets' heads, then all pop at once.
 */
export const BOX_LAND_MS = 1_500;
// A bit slower than first built (João, 2026-12-16), so each throw reads.
export const THROW_GAP_MS = 1_200;
export const THROW_FLIGHT_MS = 1_000;
/**
 * After the last box lands, the camera visits each player in turn, quickly, to show off their face and the boxes on
 * their head (João, 2026-12-16: "see the memes in all their glory"), then pans back out for the host's pop.
 */
export const TOUR_EACH_MS = 1_100;
export const TOUR_OUT_MS = 900;
export const POP_MS = 2_200;
/** Into the pop, when the smoke has swallowed the boxes and what was inside comes out (the TV's POP.apply). */
export const POP_APPLY_MS = 700;
/** Into the box step: when the last box lands, and when the pop starts (after the tour of `players`). */
export const tossMs = (throws: number) => BOX_LAND_MS + throws * THROW_GAP_MS + THROW_FLIGHT_MS;
export const popStartMs = (throws: number, players: number) => tossMs(throws) + players * TOUR_EACH_MS + TOUR_OUT_MS;
export const boxesMs = (throws: number, players: number) => popStartMs(throws, players) + POP_MS;
/** Reading the question before the answers show: 3 s plus 0.2 s a word, at most 7 s. */
export const readMs = (question: string) => Math.min(7_000, 3_000 + 200 * question.trim().split(/\s+/).length);
/** A correct answer earns BASE_POINTS, plus up to SPEED_POINTS for answering fast. */
export const BASE_POINTS = 500;
export const SPEED_POINTS = 500;

/** The four answer arenas, shared by the TV floor panels and the phone buttons. Shapes help colour-blind players. */
export const ARENAS = [
  { shape: '▲', color: '#d64541' },
  { shape: '◆', color: '#3b6fd6' },
  { shape: '●', color: '#e0a526' },
  { shape: '■', color: '#2f9e57' },
] as const;

/** The debuffs a phone can carry into a question (Power Plays, DESIGN.md). Each is a stack count. */
export const DEBUFFS = ['bomble', 'gloop', 'freeze', 'nibblers'] as const;
export type Debuff = (typeof DEBUFFS)[number];
export type Debuffs = Partial<Record<Debuff, number>>;
export const MAX_STACKS = 5;

/** One Power Play box: who throws it, at whom, and what's inside. */
export interface Throw { from: string; to: string; power: Debuff }

/**
 * boxes: the box toss, only when someone has Power Plays coming. read: the question shows, the answers don't yet
 * (blank trays, blank cards), and the debuffs are already on. question: answers open, phones tap. reveal: characters
 * walk to their arena, the right one lights up. tally: the counters add this question's points.
 */
export type Step = 'boxes' | 'read' | 'question' | 'reveal' | 'tally';

export interface GameView {
  step: Step;
  /** 0-based question number, and how many questions the game has. */
  index: number;
  total: number;
  category: string;
  difficulty: string;
  question: string;
  /** Blank strings until the question step, so nobody reads ahead. */
  answers: string[];
  /** Server clock (ms). Clients correct for their own clock with serverNow. */
  stepStartedAt: number;
  stepEndsAt: number;
  answerEndsAt: number;
  serverNow: number;
  /** Who has answered. Which answer stays secret until the reveal. */
  answered: string[];
  /** Revealed from the reveal step on. */
  correct?: number;
  choices?: Record<string, number | null>;
  gained?: Record<string, number>;
  /** Totals. They include this question's points from the tally step on. */
  scores: Record<string, number>;
  /** Debuffs on players for this question (they last one question), and those waiting for the next one. */
  debuffs: Record<string, Debuffs>;
  next: Record<string, Debuffs>;
  /** This question's boxes, in throwing order (the boxes step plays them). */
  throws: Throw[];
  /** Everyone in the game, in the order the camera visits them after the toss (DESIGN.md, box delivery). */
  tour: string[];
}

export interface PublicPlayer {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  hasMask: boolean;
  /** Locked in: name, colour and face are final, and the player is waiting for the host to start. */
  ready: boolean;
}

export interface RoomState {
  code: string;
  phase: Phase;
  players: PublicPlayer[];
  joinUrl: string;
  /** Present while playing, and on the final standings. */
  game?: GameView;
}

export type Ack = { ok: true } | { ok: false; error: string };
export type TvAck = { ok: true; code: string; tvToken: string } | { ok: false; error: string };
export type JoinAck = { ok: true; playerId: string; token: string } | { ok: false; error: string };

export interface ClientToServer {
  'tv:create': (cb: (r: TvAck) => void) => void;
  'tv:resume': (p: { code: string; tvToken: string }, cb: (r: TvAck) => void) => void;
  'tv:start': (cb: (r: Ack) => void) => void;
  'player:join': (p: { code: string; name: string; token?: string }, cb: (r: JoinAck) => void) => void;
  'player:color': (p: { color: string }, cb: (r: Ack) => void) => void;
  /** A face photo as a JPEG data URL, already cropped square on the phone. null removes it. */
  'player:mask': (p: { dataUrl: string | null }, cb: (r: Ack) => void) => void;
  /** Lock in (needs a face) or unlock to change your look. */
  'player:ready': (p: { ready: boolean }, cb: (r: Ack) => void) => void;
  /** Back to the lobby after the final standings, with the same players. */
  'tv:again': (cb: (r: Ack) => void) => void;
  /** The first tap is final. index guards against a late tap landing on the next question. */
  'player:answer': (p: { index: number; choice: number }, cb: (r: Ack) => void) => void;
}

export interface ServerToClient {
  'room:state': (s: RoomState) => void;
  /** Sent only to the TV, plus the player's own phone. Images are too heavy to repeat in every room:state. */
  'room:mask': (p: { playerId: string; dataUrl: string | null }) => void;
  /** Only to the player: their own answer, so a reloaded phone still shows it before the reveal. */
  'game:mine': (p: { index: number; choice: number | null }) => void;
}
