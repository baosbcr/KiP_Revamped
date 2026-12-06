// Where questions come from: Open Trivia DB (https://opentdb.com, CC BY-SA 4.0), with a local pack as the fallback
// when the internet is down or the API is busy.
import { readFileSync } from 'node:fs';
import type { Question } from './game.ts';

const API = 'https://opentdb.com';
const TIMEOUT_MS = 6_000;

interface PackQuestion { category: string; difficulty: string; question: string; correct: string; wrong: string[] }

/** Fisher–Yates, so the right answer lands in a random arena. */
export function shuffle<T>(items: T[], random = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function toQuestion(q: PackQuestion, random = Math.random): Question {
  const answers = shuffle([q.correct, ...q.wrong], random);
  return { category: q.category, difficulty: q.difficulty, question: q.question, answers, correct: answers.indexOf(q.correct) };
}

/** Questions for one game from a local pack, in random order. */
export function fromPack(amount: number, file = new URL('../packs/starter.json', import.meta.url)): Question[] {
  const pack = JSON.parse(readFileSync(file, 'utf8')) as { questions: PackQuestion[] };
  return shuffle(pack.questions).slice(0, amount).map(q => toQuestion(q));
}

// One session token for the whole server: OpenTDB then won't repeat a question until it runs out, so a whole
// evening of games stays fresh. It expires after 6 h of no use, and the API tells us when to get a new one.
let token: string | undefined;

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** OpenTDB's url3986 encoding avoids HTML entities: every field is just percent-encoded. */
const decode = (s: string) => decodeURIComponent(s);

export async function fromOpenTdb(amount: number): Promise<Question[]> {
  token ??= (await getJson(`${API}/api_token.php?command=request`)).token;
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await getJson(`${API}/api.php?amount=${amount}&type=multiple&encode=url3986&token=${token}`);
    // 3 = token not found, 4 = token has used every question: get a fresh one and retry once.
    if (data.response_code === 3 || data.response_code === 4) {
      token = (await getJson(`${API}/api_token.php?command=request`)).token;
      continue;
    }
    if (data.response_code !== 0) throw new Error(`OpenTDB response code ${data.response_code}`);
    return (data.results as any[]).map(r => toQuestion({
      category: decode(r.category).replace(/^(Entertainment|Science): /, ''),
      difficulty: decode(r.difficulty),
      question: decode(r.question),
      correct: decode(r.correct_answer),
      wrong: (r.incorrect_answers as string[]).map(decode),
    }));
  }
  throw new Error('OpenTDB kept rejecting the session token');
}

/** OpenTDB first, then the local pack. Never throws for a network problem. */
export async function questionsForGame(amount: number, log = console.log): Promise<{ questions: Question[]; source: string }> {
  try {
    const questions = await fromOpenTdb(amount);
    if (questions.length >= amount) return { questions, source: 'Open Trivia DB' };
    log(`Open Trivia DB returned only ${questions.length} questions, using the local pack`);
  } catch (err) {
    log(`Open Trivia DB unavailable (${err instanceof Error ? err.message : err}), using the local pack`);
  }
  return { questions: fromPack(amount), source: 'local pack' };
}
