// The question loop: [boxes →] read → question → reveal → tally, once per question. Pure logic driven by a clock, so it can be
// unit-tested. The server calls tick() when stepEndsAt passes, and on answers and drops.
import {
  ANSWER_MS, DEBUFFS, LEAD_FULL, MAX_STACKS, PARTY_POINTS, RANK_POINTS, REVEAL_MS, TABLE_POWERS, boxesMs, groupsOf, tallyMs,
  tallyOrder, readMs, rightWeight, speedRange, wrongWeight, type BuffsView, type Debuff, type Debuffs, type Gain,
  type GameView, type Power, type Step, type Throw,
} from '../shared/protocol.ts';

export interface Question {
  category: string;
  difficulty: string;
  question: string;
  answers: string[];
  /** Index into answers. */
  correct: number;
}

export interface Game {
  questions: Question[];
  index: number;
  step: Step;
  questionStartedAt: number;
  answerEndsAt: number;
  stepStartedAt: number;
  stepEndsAt: number;
  /** This question's answers: player id → choice and when it arrived. */
  answers: Map<string, { choice: number; at: number }>;
  /** This question's points, worked out once at the reveal (the "one combined tally"). */
  gained: Map<string, Gain>;
  /** Totals, without this question's points until the tally step. */
  scores: Map<string, number>;
  /** Debuffs on players for this question; they last one question. */
  debuffs: Map<string, Debuffs>;
  /** Debuffs given since, waiting for the next question. */
  next: Map<string, Debuffs>;
  /** This question's boxes, in throwing order. */
  throws: Throw[];
  /** Buffs on players for this question (they last one question), and how many Points Parties are on. */
  buffs: Map<string, Buffs>;
  parties: number;
  /** Every player throws one random Power Play each question (until the pick screen exists). */
  randomPowers: boolean;
  /** Dev only: the random draw picks only from these (all when empty). */
  powerPool: Power[];
  rng: () => number;
}

/** Doubler; 50/50 with the two wrong answers it takes away; Bet with who it's on. */
export interface Buffs { doubler?: true; fifty?: number[]; bet?: string }

export interface GameOptions {
  randomPowers?: boolean;
  powerPool?: Power[];
  rng?: () => number;
}

/** After the last answer is in, a short beat so the last tap registers on the TV before the walk. */
export const ALL_IN_BEAT_MS = 700;

export function newGame(questions: Question[], playerIds: string[], now: number, opts: GameOptions = {}): Game {
  const game: Game = {
    questions, index: 0, step: 'read', questionStartedAt: now, answerEndsAt: 0, stepStartedAt: now, stepEndsAt: 0,
    answers: new Map(), gained: new Map(), scores: new Map(playerIds.map(id => [id, 0])),
    debuffs: new Map(), next: new Map(), throws: [], buffs: new Map(), parties: 0,
    randomPowers: opts.randomPowers ?? false, powerPool: opts.powerPool ?? [], rng: opts.rng ?? Math.random,
  };
  openQuestion(game, 0, now);
  return game;
}

const pick = <T>(xs: readonly T[], rng: () => number): T => xs[Math.floor(rng() * xs.length)];

/** Adds stacks to a player's debuffs, capped. */
function addStacks(m: Map<string, Debuffs>, id: string, power: Debuff, n: number) {
  const d = { ...m.get(id) };
  const v = Math.max(0, Math.min(MAX_STACKS, (d[power] ?? 0) + n));
  if (v) d[power] = v; else delete d[power];
  if (Object.keys(d).length) m.set(id, d); else m.delete(id);
}

function openQuestion(game: Game, index: number, now: number) {
  game.index = index;
  game.answers.clear();
  game.gained.clear();
  game.debuffs = game.next; // what was given since lands now, for this question only
  game.next = new Map();
  // Every box is one stack. Those given from the PC come from a random other player (there's no pick screen yet).
  const ids = [...game.scores.keys()];
  const others = (id: string) => ids.filter(o => o !== id);
  const throws: Throw[] = [];
  for (const [to, d] of game.debuffs) for (const power of DEBUFFS) {
    for (let i = 0; i < (d[power] ?? 0); i++) throws.push({ from: pick(others(to), game.rng) ?? to, to, power });
  }
  game.buffs = new Map();
  game.parties = 0;
  // Random powers (João, 2026-12-16): each player throws one random Power Play: a debuff (or Double Trouble) at a random
  // opponent, a buff on themselves, a bet on anyone (themselves included), a Points Party for the table.
  if (game.randomPowers) for (const from of ids) {
    if (!others(from).length) continue;
    const pool = DRAW.filter(([p]) => (!game.powerPool.length || game.powerPool.includes(p)) && (ids.length >= 3 || !TABLE_POWERS.includes(p)));
    if (!pool.length) continue;
    const power = weighted(pool, game.rng);
    const t = drawPower(game, from, power, ids, others);
    if (t) throws.push(t);
  }
  // Shuffled, so one player's boxes don't all fly in a row.
  for (let i = throws.length - 1; i > 0; i--) { const j = Math.floor(game.rng() * (i + 1)); [throws[i], throws[j]] = [throws[j], throws[i]]; }
  game.throws = throws;
  if (throws.length) setStep(game, 'boxes', now, boxesMs(throws, ids.length));
  else setStep(game, 'read', now, readMs(game.questions[index].question));
}

/**
 * How often each Power Play comes up in the random draw (a suggestion, 2026-12-16): debuffs most, Double Trouble and
 * Points Party rarer.
 */
const DRAW: [Power, number][] = [
  ['bomble', 2], ['gloop', 2], ['freeze', 2], ['nibblers', 2], ['double', 1],
  ['doubler', 2], ['fifty', 2], ['bet', 2], ['party', 1],
];
function weighted(pool: [Power, number][], rng: () => number): Power {
  let r = rng() * pool.reduce((a, [, w]) => a + w, 0);
  for (const [p, w] of pool) if ((r -= w) < 0) return p;
  return pool[pool.length - 1][0];
}

/** Applies one drawn Power Play from `from` and returns its box, or undefined if it can't go anywhere. */
function drawPower(game: Game, from: string, power: Power, ids: string[], others: (id: string) => string[]): Throw | undefined {
  const rng = game.rng;
  if (power === 'party') { game.parties++; return { from, to: from, power }; }
  if (power === 'doubler' || power === 'fifty' || power === 'bet') {
    const b = { ...game.buffs.get(from) };
    if (b[power]) return; // one of each a question
    if (power === 'doubler') b.doubler = true;
    if (power === 'bet') b.bet = pick(ids, rng);
    if (power === 'fifty') {
      const q = game.questions[game.index];
      const wrong = q.answers.map((_, i) => i).filter(i => i !== q.correct);
      for (let i = wrong.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [wrong[i], wrong[j]] = [wrong[j], wrong[i]]; }
      b.fifty = wrong.slice(0, 2).sort();
    }
    game.buffs.set(from, b);
    return { from, to: from, power };
  }
  const to = pick(others(from), rng);
  const room = (d: Debuff) => (game.debuffs.get(to)?.[d] ?? 0) < MAX_STACKS;
  if (power === 'double') {
    // Two different debuffs in one box.
    const two = DEBUFFS.filter(room).map(d => [d, rng()] as const).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([d]) => d);
    if (two.length < 2) return;
    for (const d of two) addStacks(game.debuffs, to, d, 1);
    return { from, to, power, inside: two };
  }
  if (!room(power)) return;
  addStacks(game.debuffs, to, power, 1);
  return { from, to, power };
}

/**
 * Adds the buffs to the question's points: Doubler doubles rank + speed (penalties too); each Points Party gives
 * PARTY_POINTS to everyone who's right (a party clock at 0 for those who answered wrong); a Bet adds what the bet-on
 * player made, buffs included, before bets (so bets don't feed on each other).
 */
export function withBuffs(base: Map<string, Gain>, buffs: Map<string, Buffs>, parties: number, answered: Set<string>, right: Set<string>): Map<string, Gain> {
  const out = new Map<string, Gain>();
  for (const [id, g0] of base) {
    const g: Gain = { ...g0 }, b = buffs.get(id);
    if (b?.doubler) g.doubler = g.rank + g.speed;
    // The doubler and each Points Party add place + speed again (João, 2026-12-16): 0 and -60 with a party is
    // another -60 per party.
    if (parties && answered.has(id)) g.party = Array(parties).fill(g.rank + g.speed);
    g.total = g.rank + g.speed + (g.doubler ?? 0) + (g.party ?? []).reduce((a, v) => a + v, 0);
    out.set(id, g);
  }
  const before = new Map([...out].map(([id, g]) => [id, g.total]));
  for (const [id, g] of out) {
    const on = buffs.get(id)?.bet;
    if (on === undefined) continue;
    g.bet = before.get(on) ?? 0;
    g.betOn = on;
    g.total += g.bet;
  }
  return out;
}

function setStep(game: Game, step: Step, now: number, ms: number) {
  game.step = step;
  game.stepStartedAt = now;
  game.stepEndsAt = now + ms;
}

/**
 * Gives a player debuffs for the next question, added to any already waiting there (stacks, capped). Power Plays will
 * call this; for now the dev route does.
 */
export function giveDebuffs(game: Game, playerId: string, give: Debuffs): Debuffs {
  for (const k of DEBUFFS) {
    const n = give[k];
    if (typeof n === 'number' && Number.isInteger(n)) addStacks(game.next, playerId, k, n);
  }
  return { ...game.next.get(playerId) };
}

/**
 * Every player's points for the question (bounce-back scoring, DESIGN.md). `scores` are the totals going in; last place
 * is the lowest among `inGame` (the connected players), so a dropout sitting on 0 doesn't make everyone's range harsh.
 * `answers` hold the choice and seconds taken. Equal times share the better place.
 */
export function scoreQuestion(
  scores: Map<string, number>, inGame: string[], answers: Map<string, { choice: number; t: number }>, correct: number,
): Map<string, Gain> {
  const pool = inGame.filter(id => scores.has(id));
  const last = Math.min(...(pool.length ? pool : [...scores.keys()]).map(id => scores.get(id)!));
  const right = [...answers].filter(([, a]) => a.choice === correct).sort((a, b) => a[1].t - b[1].t);
  const out = new Map<string, Gain>();
  for (const [id, total] of scores) {
    const a = answers.get(id);
    if (!a) { out.set(id, { rank: 0, speed: 0, total: 0 }); continue; }
    const lead = Math.min(1, Math.max(0, (total - last) / LEAD_FULL));
    const { hi, lo } = speedRange(lead);
    let rank = 0, speed: number;
    if (a.choice === correct) {
      const place = right.findIndex(([, b]) => b.t === a.t);
      rank = RANK_POINTS[Math.min(place, RANK_POINTS.length - 1)];
      speed = hi * rightWeight(a.t);
    } else speed = lo * wrongWeight(a.t);
    speed = Math.round(speed / 10) * 10 || 0;
    out.set(id, { rank, speed, total: rank + speed });
  }
  return out;
}

/** Returns an error message for the player, or undefined if the answer was taken. */
export function answer(game: Game, playerId: string, index: unknown, choice: unknown, now: number): string | undefined {
  if (game.step !== 'question' || index !== game.index || now > game.answerEndsAt) return 'Too late!';
  if (!game.scores.has(playerId)) return 'You are not in this game.';
  const q = game.questions[game.index];
  if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= q.answers.length) {
    return 'Something went wrong.';
  }
  if (game.answers.has(playerId)) return 'You already answered.';
  game.answers.set(playerId, { choice, at: now });
}

/** Ends the answer window early once every connected player has answered. Returns true if it did. */
export function closeIfAllIn(game: Game, connectedIds: string[], now: number): boolean {
  if (game.step !== 'question' || !connectedIds.length) return false;
  if (!connectedIds.every(id => game.answers.has(id))) return false;
  const end = Math.min(game.answerEndsAt, now + ALL_IN_BEAT_MS);
  if (end === game.answerEndsAt) return false;
  game.answerEndsAt = game.stepEndsAt = end;
  return true;
}

/**
 * Moves on if the current step is over. Returns 'over' after the last tally, 'moved' after any other step change,
 * or undefined if it's too early.
 */
/** `inGame`: the connected players (for bounce-back scoring's last place); everyone if left out. */
export function tick(game: Game, now: number, inGame?: string[]): 'moved' | 'over' | undefined {
  if (now < game.stepEndsAt) return;
  if (game.step === 'boxes') {
    setStep(game, 'read', now, readMs(game.questions[game.index].question));
    return 'moved';
  }
  if (game.step === 'read') {
    setStep(game, 'question', now, ANSWER_MS);
    game.questionStartedAt = now;
    game.answerEndsAt = game.stepEndsAt;
    return 'moved';
  }
  if (game.step === 'question') {
    const q = game.questions[game.index];
    const answers = new Map([...game.answers].map(([id, a]) => [id, { choice: a.choice, t: (a.at - game.questionStartedAt) / 1000 }]));
    const base = scoreQuestion(game.scores, inGame ?? [...game.scores.keys()], answers, q.correct);
    const right = new Set([...answers].filter(([, a]) => a.choice === q.correct).map(([id]) => id));
    game.gained = withBuffs(base, game.buffs, game.parties, new Set(answers.keys()), right);
    setStep(game, 'reveal', now, REVEAL_MS);
    return 'moved';
  }
  if (game.step === 'reveal') {
    for (const [id, g] of game.gained) game.scores.set(id, (game.scores.get(id) ?? 0) + g.total);
    const parts = Object.fromEntries(game.gained);
    setStep(game, 'tally', now, tallyMs(tallyOrder(parts, [...game.scores.keys()]).map(id => groupsOf(parts[id]))));
    return 'moved';
  }
  if (game.index + 1 >= game.questions.length) return 'over';
  openQuestion(game, game.index + 1, now);
  return 'moved';
}

export function view(game: Game, now: number): GameView {
  const q = game.questions[game.index];
  const revealed = game.step === 'reveal' || game.step === 'tally';
  const shown = revealed || game.step === 'question';
  return {
    step: game.step,
    index: game.index,
    total: game.questions.length,
    category: q.category,
    difficulty: q.difficulty,
    question: q.question,
    answers: shown ? q.answers : q.answers.map(() => ''),
    stepStartedAt: game.stepStartedAt,
    stepEndsAt: game.stepEndsAt,
    answerEndsAt: game.answerEndsAt,
    serverNow: now,
    answered: [...game.answers.keys()],
    ...(revealed && {
      correct: q.correct,
      choices: Object.fromEntries([...game.scores.keys()].map(id => [id, game.answers.get(id)?.choice ?? null])),
      gained: Object.fromEntries([...game.gained].map(([id, g]) => [id, g.total])),
      parts: Object.fromEntries(game.gained),
    }),
    scores: Object.fromEntries(game.scores),
    debuffs: Object.fromEntries(game.debuffs),
    next: Object.fromEntries(game.next),
    buffs: Object.fromEntries([...game.buffs].map(([id, b]) => [id, {
      ...(b.doubler && { doubler: true }), ...(b.fifty && { fifty: true }), ...(b.bet !== undefined && { bet: true }),
    } as BuffsView])),
    parties: game.parties,
    ...(shown && { fifty: Object.fromEntries([...game.buffs].filter(([, b]) => b.fifty).map(([id, b]) => [id, b.fifty!])) }),
    throws: game.throws,
    tour: [...game.scores.keys()],
  };
}
