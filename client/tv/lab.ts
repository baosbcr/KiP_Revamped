// The TV lab (dev only): tv.html?lab runs a game right in the page, no server room and no bots. It's the server's own
// game logic (server/game.ts), driven by the page's clock, with made-up players who answer on their own. A small panel
// picks how many players and which Power Plays get drawn, skips to the next step or holds the current one.
import * as G from '../../server/game.ts';
import { BUFFS, DEBUFFS, PLAYER_COLORS, type Power, type RoomState } from '../../shared/protocol.ts';

const NAMES = ['Ana', 'Rui', 'Tom', 'Eva', 'Zé', 'Bia', 'Gil', 'Mia'];
const POWERS: Power[] = [...DEBUFFS, 'double', ...BUFFS];
const Q = (question: string, answers: string[]): G.Question => ({ category: 'Lab', difficulty: 'easy', question, answers, correct: 0 });
const QUESTIONS = [
  Q('Which planet is known as the Red Planet?', ['Mars', 'Venus', 'Jupiter', 'Saturn']),
  Q('What is the capital of Portugal?', ['Lisbon', 'Porto', 'Coimbra', 'Faro']),
  Q('How many legs does a spider have?', ['Eight', 'Six', 'Ten', 'Twelve']),
  Q('Which gas do plants take in from the air?', ['Carbon dioxide', 'Oxygen', 'Nitrogen', 'Helium']),
  Q('What is the largest ocean on Earth?', ['Pacific Ocean', 'Atlantic Ocean', 'Indian Ocean', 'Arctic Ocean']),
  Q('Which instrument has 88 keys?', ['Piano', 'Accordion', 'Organ', 'Harpsichord']),
  Q('In which year did the first person walk on the Moon?', ['1969', '1972', '1965', '1959']),
  Q('What is the hardest natural substance?', ['Diamond', 'Quartz', 'Granite', 'Iron']),
  Q('Which animal is the fastest on land?', ['Cheetah', 'Lion', 'Pronghorn', 'Greyhound']),
];

export function startLab(render: (s: RoomState) => void) {
  let n = 4, pool: Power[] = ['party', 'bomble', 'doubler', 'bet'], hold = false;
  let game: G.Game | undefined, ids: string[] = [];
  /** When each made-up player answers this question (ms into it) and what. */
  let plan = new Map<string, { at: number; choice: number }>();
  let planned = -1;

  const players = () => ids.map((id, i) => ({ id, name: NAMES[i], color: PLAYER_COLORS[i % PLAYER_COLORS.length], connected: true, hasMask: false, ready: true }));
  const state = (): RoomState => ({ code: 'LAB', phase: game ? 'playing' : 'lobby', players: players(), joinUrl: '', game: game && G.view(game, Date.now()) });

  function start() {
    ids = NAMES.slice(0, n).map((name, i) => `lab-${i}-${name}`);
    // Back to the lobby first, so the TV stages the new game's first question afresh.
    game = undefined;
    render(state());
    game = G.newGame(QUESTIONS, ids, Date.now(), { randomPowers: true, powerPool: pool });
    planned = -1;
    render(state());
  }

  // The clock: answers come in, steps move on (unless held).
  setInterval(() => {
    if (!game) return;
    const now = Date.now();
    if (game.step === 'question' && planned !== game.index) {
      planned = game.index;
      // Most get it right, at different speeds; one in four doesn't answer quickly.
      plan = new Map(ids.map(id => [id, { at: 1500 + Math.random() * 9000, choice: Math.random() < 0.65 ? 0 : 1 + Math.floor(Math.random() * 3) }]));
    }
    let changed = false;
    if (game.step === 'question') {
      for (const [id, a] of plan) {
        if (!game.answers.has(id) && now - game.questionStartedAt >= a.at) { G.answer(game, id, game.index, a.choice, now); changed = true; }
      }
      if (G.closeIfAllIn(game, ids, now)) changed = true;
    }
    if (hold) game.stepEndsAt = Math.max(game.stepEndsAt, now + 1000);
    const r = G.tick(game, now, ids);
    if (r === 'over') { game = undefined; changed = true; }
    if (r || changed) render(state());
  }, 100);

  // The panel.
  const panel = document.createElement('div');
  panel.id = 'lab';
  panel.innerHTML = `
    <b>TV lab</b>
    <label>Players <input id="labN" type="number" min="2" max="8" value="${n}"></label>
    <div id="labPowers">${POWERS.map(p => `<label><input type="checkbox" value="${p}" ${pool.includes(p) ? 'checked' : ''}>${p}</label>`).join('')}</div>
    <div class="row"><button id="labStart">New game</button><button id="labSkip">Next step ▸</button><label><input id="labHold" type="checkbox">Hold</label></div>
    <div id="labStep"></div>`;
  document.body.append(panel);
  const style = document.createElement('style');
  style.textContent = `#lab { position: fixed; left: 8px; bottom: 90px; z-index: 50; background: #222d; color: #fff;
      font: 12px system-ui; padding: 8px 10px; border-radius: 8px; display: grid; gap: 6px; max-width: 170px; }
    #lab input[type=number] { width: 40px; } #labPowers { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 6px; }
    #lab .row { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; } #lab button { font: inherit; padding: 2px 6px; }`;
  document.head.append(style);
  const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
  $('labN').onchange = () => { n = Math.min(8, Math.max(2, Number($('labN').value) || 4)); start(); };
  $('labPowers').onchange = () => {
    pool = [...panel.querySelectorAll<HTMLInputElement>('#labPowers input:checked')].map(i => i.value as Power);
    if (game) game.powerPool = pool; // from the next question
  };
  $('labStart').onclick = start;
  $('labSkip').onclick = () => { if (game) { game.stepEndsAt = Date.now(); if (game.step === 'question') game.answerEndsAt = Date.now(); } };
  $('labHold').onchange = () => { hold = $('labHold').checked; };
  setInterval(() => { $('labStep').textContent = game ? `Q${game.index + 1} · ${game.step}${hold ? ' (held)' : ''}` : 'no game'; }, 250);

  document.getElementById('status')!.textContent = '';
  start();
  // Dev hook, to drive it from the console too.
  (window as unknown as { __lab: unknown }).__lab = { get game() { return game; }, start, set n(v: number) { n = v; }, set pool(v: Power[]) { pool = v; } };
}
