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
/** Everyone runs to their arena (the trays are well in front of the landing strip), then the right one lights up. */
export const REVEAL_MS = 6_500;
/**
 * The tally goes one player at a time (client/tv/main.ts): the camera pans to them, each part of their points counts up
 * in its own clock over their head, and the clocks merge into their score. Then back out.
 */
export const TALLY_EACH_MS = 2_900;
/** After the last player: back out, everyone's clock drops into their score, the totals count. */
export const TALLY_END_MS = 3_000;
/**
 * A player's turn, in seconds (João, 2026-12-16). Their clocks come in groups: place and speed, which merge into one;
 * then all their buffs (the doubler, one clock per Points Party, the bet), popping in one at a time on top and counting
 * up, which merge into a buff total; then that merges into the place + speed clock.
 */
export const TALLY_T = { popAt: 0.35, step: 0.85, settle: 0.9, merge: 0.35, gap: 0.25, hold: 0.45 };
export function turnPlan(groups: number[]) {
  const T = TALLY_T, pops: number[][] = [], collapse: number[] = [], merge: number[] = [];
  let cur = T.popAt;
  groups.forEach((n, i) => {
    pops.push(Array.from({ length: n }, (_, j) => cur + j * T.step));
    let end = cur + (n - 1) * T.step + T.settle;
    collapse.push(end);
    if (i > 0 && n > 1) end += T.merge + 0.1;
    merge.push(end);
    cur = end + T.merge + T.gap;
  });
  return { pops, collapse, merge, len: merge[merge.length - 1] + T.merge + T.hold };
}
/** A turn with these clock groups (see turnPlan). */
export const turnMs = (groups: number[]) => Math.round(turnPlan(groups).len * 1000);
/** The whole tally, from each shown player's clock groups. */
export const tallyMs = (turns: number[][]) => turns.reduce((a, g) => a + turnMs(g), 0) + TALLY_END_MS;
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
/**
 * Into the box step: when the last box lands, and when the pop starts (after the tour of `players`). Only boxes that fly
 * take a throw's turn: a buff for yourself just lands at your feet.
 */
export const tossMs = (throws: Throw[]) => BOX_LAND_MS + throws.filter(flies).length * THROW_GAP_MS + THROW_FLIGHT_MS;
export const popStartMs = (throws: Throw[], players: number) => tossMs(throws) + players * TOUR_EACH_MS + TOUR_OUT_MS;
export const boxesMs = (throws: Throw[], players: number) => popStartMs(throws, players) + POP_MS;
/** Reading the question before the answers show: 3 s plus 0.2 s a word, at most 7 s. */
export const readMs = (question: string) => Math.min(7_000, 3_000 + 200 * question.trim().split(/\s+/).length);
/**
 * Bounce-back scoring (DESIGN.md, numbers to tune in playtests). Rank points by place among the right answers, fastest
 * first; speed points in each player's own range, which narrows on top and widens below the further they lead last place.
 */
export const RANK_POINTS = [300, 250, 210, 180, 150, 120, 100, 80];
/** A lead this big over last place gets the harshest range. */
export const LEAD_FULL = 3000;
export const speedRange = (lead: number) => ({ hi: 500 - 250 * lead, lo: -100 - 900 * lead });
/** Answer time (s) weights: full for the first 0.5 s, then dropping. Wrong answers are less forgiving. */
export const rightWeight = (t: number) => (t <= 0.5 ? 1 : Math.exp(-(t - 0.5) / 7));
export const wrongWeight = (t: number) => (t <= 0.5 ? 1 : 0.3 + 0.7 * Math.exp(-(t - 0.5) / 8));
/** Points Party: each party gives everyone who's right this much (a suggestion, 2026-12-16; tune in playtests). */
export const PARTY_POINTS = 200;
/**
 * One player's points for a question, in parts so the tally can show each. No answer scores nothing. A buff's part is
 * there only if they had it (even when it came to 0): doubler adds rank + speed again, penalties included; party is
 * for answering right while a Points Party is on; bet is what the player they bet on (`betOn`) made.
 */
/** party: one entry per Points Party. */
export interface Gain { rank: number; speed: number; doubler?: number; party?: number[]; bet?: number; betOn?: string; total: number }
/** How many buff clocks a player's tally turn shows: the doubler, one per party, the bet. */
export const buffClocks = (g: Gain) => (g.doubler !== undefined ? 1 : 0) + (g.party?.length ?? 0) + (g.bet !== undefined ? 1 : 0);
/** A player's tally clocks, in groups (turnPlan): place and speed, then all their buffs. */
export const groupsOf = (g: Gain) => (buffClocks(g) ? [2, buffClocks(g)] : [2]);
const hasBuffPoints = (g: Gain) => !!g.doubler || !!g.bet || !!g.party?.some(v => v);
/**
 * Whose points the tally shows, in order: highest points this question first (ties in join order). Anyone with
 * nothing to show (no answer, no bet) is skipped.
 */
export function tallyOrder(parts: Record<string, Gain>, ids: string[]): string[] {
  return ids.filter(id => parts[id] && (parts[id].rank || parts[id].speed || hasBuffPoints(parts[id])))
    .sort((a, b) => parts[b].total - parts[a].total || ids.indexOf(a) - ids.indexOf(b));
}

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

/**
 * Every Power Play (DESIGN.md, Debuff catalogue). Double Trouble is two debuffs in one box. The buffs: Doubler, 50/50
 * and Bet are played on yourself (who you bet on stays hidden until the reveal); Points Party is for the whole table.
 */
export const BUFFS = ['doubler', 'fifty', 'bet', 'party'] as const;
export type Buff = (typeof BUFFS)[number];
export type Power = Debuff | 'double' | Buff;
/** Bet and Points Party need 3+ players, as in KiP. */
export const TABLE_POWERS: Power[] = ['bet', 'party'];
/**
 * One Power Play box: who throws it, at whom, and what's inside (`inside`: Double Trouble's two debuffs). A buff for
 * yourself has `to` = `from`.
 */
export interface Throw { from: string; to: string; power: Power; inside?: Debuff[] }
/**
 * Boxes that fly onto a head. A buff for yourself, and a Points Party, just land at your feet (the party's disco ball
 * stays in its box until the host pops them all, João 2026-12-16).
 */
export const flies = (t: Throw) => t.to !== t.from;
/** A player's buffs on this question, as everyone may see them (not who a bet is on). */
export interface BuffsView { doubler?: true; fifty?: true; bet?: true }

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
  /** The same points in their parts (rank and speed), for the tally's readouts. */
  parts?: Record<string, Gain>;
  /** Totals. They include this question's points from the tally step on. */
  scores: Record<string, number>;
  /** Debuffs on players for this question (they last one question), and those waiting for the next one. */
  debuffs: Record<string, Debuffs>;
  next: Record<string, Debuffs>;
  /** Buffs on players for this question, and how many Points Parties are on. */
  buffs: Record<string, BuffsView>;
  parties: number;
  /** 50/50: the two wrong answers each holder no longer sees, from the question step on. */
  fifty?: Record<string, number[]>;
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
