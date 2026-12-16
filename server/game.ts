// The question loop: question → reveal → tally, once per question. Pure logic driven by a clock, so it can be
// unit-tested. The server calls tick() when stepEndsAt passes, and on answers and drops.
import {
  ANSWER_MS, BASE_POINTS, DEBUFFS, MAX_STACKS, REVEAL_MS, SPEED_POINTS, TALLY_MS, type Debuffs, type GameView, type Step,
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
  stepEndsAt: number;
  /** This question's answers: player id → choice and when it arrived. */
  answers: Map<string, { choice: number; at: number }>;
  /** This question's points, worked out once at the reveal (the "one combined tally"). */
  gained: Map<string, number>;
  /** Totals, without this question's points until the tally step. */
  scores: Map<string, number>;
  /** Debuffs on players for this question; they last one question. */
  debuffs: Map<string, Debuffs>;
  /** Debuffs given since, waiting for the next question. */
  next: Map<string, Debuffs>;
}

/** After the last answer is in, a short beat so the last tap registers on the TV before the walk. */
export const ALL_IN_BEAT_MS = 700;

export function newGame(questions: Question[], playerIds: string[], now: number): Game {
  const game: Game = {
    questions, index: 0, step: 'question', questionStartedAt: now, answerEndsAt: 0, stepEndsAt: 0,
    answers: new Map(), gained: new Map(), scores: new Map(playerIds.map(id => [id, 0])),
    debuffs: new Map(), next: new Map(),
  };
  openQuestion(game, 0, now);
  return game;
}

function openQuestion(game: Game, index: number, now: number) {
  game.index = index;
  game.step = 'question';
  game.questionStartedAt = now;
  game.answerEndsAt = game.stepEndsAt = now + ANSWER_MS;
  game.answers.clear();
  game.gained.clear();
  game.debuffs = game.next; // what was given since lands now, for this question only
  game.next = new Map();
}

/**
 * Gives a player debuffs for the next question, added to any already waiting there (stacks, capped). Power Plays will
 * call this; for now the dev route does.
 */
export function giveDebuffs(game: Game, playerId: string, give: Debuffs): Debuffs {
  const d = { ...game.next.get(playerId) };
  for (const k of DEBUFFS) {
    const n = give[k];
    if (typeof n !== 'number' || !Number.isInteger(n)) continue;
    const v = Math.max(0, Math.min(MAX_STACKS, (d[k] ?? 0) + n));
    if (v) d[k] = v; else delete d[k];
  }
  if (Object.keys(d).length) game.next.set(playerId, d); else game.next.delete(playerId);
  return d;
}

/** Points for a correct answer given after elapsed ms: the full speed bonus at once, none at the buzzer. */
export function pointsFor(elapsedMs: number): number {
  const left = Math.min(1, Math.max(0, 1 - elapsedMs / ANSWER_MS));
  return Math.round((BASE_POINTS + SPEED_POINTS * left) / 10) * 10;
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
export function tick(game: Game, now: number): 'moved' | 'over' | undefined {
  if (now < game.stepEndsAt) return;
  if (game.step === 'question') {
    const q = game.questions[game.index];
    for (const id of game.scores.keys()) {
      const a = game.answers.get(id);
      game.gained.set(id, a && a.choice === q.correct ? pointsFor(a.at - game.questionStartedAt) : 0);
    }
    game.step = 'reveal';
    game.stepEndsAt = now + REVEAL_MS;
    return 'moved';
  }
  if (game.step === 'reveal') {
    for (const [id, pts] of game.gained) game.scores.set(id, (game.scores.get(id) ?? 0) + pts);
    game.step = 'tally';
    game.stepEndsAt = now + TALLY_MS;
    return 'moved';
  }
  if (game.index + 1 >= game.questions.length) return 'over';
  openQuestion(game, game.index + 1, now);
  return 'moved';
}

export function view(game: Game, now: number): GameView {
  const q = game.questions[game.index];
  const revealed = game.step !== 'question';
  return {
    step: game.step,
    index: game.index,
    total: game.questions.length,
    category: q.category,
    difficulty: q.difficulty,
    question: q.question,
    answers: q.answers,
    stepEndsAt: game.stepEndsAt,
    answerEndsAt: game.answerEndsAt,
    serverNow: now,
    answered: [...game.answers.keys()],
    ...(revealed && {
      correct: q.correct,
      choices: Object.fromEntries([...game.scores.keys()].map(id => [id, game.answers.get(id)?.choice ?? null])),
      gained: Object.fromEntries(game.gained),
    }),
    scores: Object.fromEntries(game.scores),
    debuffs: Object.fromEntries(game.debuffs),
    next: Object.fromEntries(game.next),
  };
}
