import { socket, session, local } from '../net.ts';
import { cropFace } from './crop.ts';
import { askFullscreen } from './fullscreen.ts';
import { phoneSettings } from './settings.ts';
import { gloopScreen } from './gloop.ts';
import { freezeScreen } from './freeze.ts';
import { nibblersScreen } from './nibblers.ts';
import type { BombleScreen } from './bomble.ts';
import { ANSWER_MS, ARENAS, PLAYER_COLORS, type Debuffs, type GameView, type RoomState } from '../../shared/protocol.ts';

interface Seat { code: string; token: string; name: string }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const codeIn = $<HTMLInputElement>('code');
const nameIn = $<HTMLInputElement>('name');
const goBtn = $<HTMLButtonElement>('go');
let me: { id: string; seat: Seat } | undefined;

codeIn.value = new URLSearchParams(location.search).get('r') ?? session.get<Seat>('kip.seat')?.code ?? '';
nameIn.value = local.get<string>('kip.name') ?? '';
(codeIn.value ? nameIn : codeIn).focus();
askFullscreen();
phoneSettings();

function show(id: 'join' | 'lobby' | 'playing' | 'over') {
  for (const s of ['join', 'lobby', 'playing', 'over']) $(s).hidden = s !== id;
  document.body.classList.toggle('game', id === 'playing');
  if (id !== 'playing') liftDebuffs();
}

function join(code: string, name: string, token?: string) {
  goBtn.disabled = true;
  socket.emit('player:join', { code, name, token }, r => {
    goBtn.disabled = false;
    if (!r.ok) {
      session.remove('kip.seat');
      me = undefined;
      show('join');
      $('joinError').textContent = r.error;
      return;
    }
    const seat = { code: code.toUpperCase(), token: r.token, name };
    me = { id: r.playerId, seat };
    session.set('kip.seat', seat);
    local.set('kip.name', name);
    $('joinError').textContent = '';
  });
}

goBtn.onclick = () => join(codeIn.value.trim(), nameIn.value.trim());
for (const el of [codeIn, nameIn]) el.addEventListener('keydown', e => { if (e.key === 'Enter') goBtn.click(); });

// Colour swatches: other players' colours are greyed out. The server has the final say.
const swatches = PLAYER_COLORS.map(c => {
  const b = document.createElement('button');
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', `Colour ${c}`);
  b.onclick = () => socket.emit('player:color', { color: c }, r => { $('lobbyError').textContent = r.ok ? '' : r.error; });
  $('swatches').append(b);
  return { c, b };
});

// Face photo: pick or shoot, crop to a circle, send. The server passes it to the TV only.
const facePic = $('facePic');
function showFace(dataUrl: string | null) {
  facePic.style.backgroundImage = dataUrl ? `url("${dataUrl}")` : '';
  facePic.textContent = dataUrl ? '' : '🙂';
}
for (const id of ['selfie', 'pick']) {
  const input = $<HTMLInputElement>(id);
  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = ''; // so picking the same file again still fires change
    if (!file) return;
    try {
      const dataUrl = await cropFace(file);
      if (!dataUrl) return;
      socket.emit('player:mask', { dataUrl }, r => {
        if (r.ok) showFace(dataUrl);
        $('lobbyError').textContent = r.ok ? '' : r.error;
      });
    } catch (err) {
      $('lobbyError').textContent = err instanceof Error ? err.message : 'Could not use that photo.';
    }
  };
}
socket.on('room:mask', ({ playerId, dataUrl }) => { if (playerId === me?.id) showFace(dataUrl); });

// Lock in: tells the host this player's look is final. Tapping again unlocks it to change something.
const readyBtn = $<HTMLButtonElement>('ready');
let amReady = false;
readyBtn.onclick = () => {
  readyBtn.disabled = true;
  socket.emit('player:ready', { ready: !amReady }, r => {
    readyBtn.disabled = false;
    $('lobbyError').textContent = r.ok ? '' : r.error;
  });
};
function renderReady(hasMask: boolean, ready: boolean) {
  amReady = ready;
  $('look').classList.toggle('locked', ready);
  readyBtn.classList.toggle('done', ready);
  readyBtn.disabled = !hasMask && !ready;
  readyBtn.textContent = ready ? 'Locked in ✓ · tap to change' : 'Lock in';
  $('readyHint').textContent = ready ? 'Waiting for the host to start…'
    : hasMask ? 'Happy with your look? Lock in so the host can start.'
    : 'Add your face to lock in.';
}

socket.on('room:state', (state: RoomState) => {
  const mine = me && state.players.find(p => p.id === me!.id);
  if (!mine) return;
  document.documentElement.style.setProperty('--me', mine.color);
  $('myName').textContent = $('myName2').textContent = mine.name;
  for (const { c, b } of swatches) {
    b.classList.toggle('mine', c === mine.color);
    b.disabled = state.players.some(p => p.id !== mine.id && p.color === c);
  }
  renderReady(mine.hasMask, mine.ready);
  show(state.phase === 'lobby' ? 'lobby' : state.phase);
  if (state.game) renderGame(state, state.game);
});

// ---- in game ----
const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};
const fmt = (n: number) => n.toLocaleString('en');
/** Rank counting ties: two players on 900 are both 1st. */
const rankOf = (scores: Record<string, number>, id: string) => 1 + Object.values(scores).filter(s => s > (scores[id] ?? 0)).length;

let myChoice: { index: number; choice: number | null } = { index: -1, choice: null };
let shown = -1; // which question the answer buttons were built for
let clockOffset = 0; // server clock minus ours
let answerEndsAt = 0;
let current: GameView | undefined;

const answerBtns = $('answers');
function buildAnswers(g: GameView) {
  answerBtns.replaceChildren(...g.answers.map((text, i) => {
    const b = document.createElement('button');
    b.style.setProperty('--a', ARENAS[i].color);
    const shape = document.createElement('span');
    shape.className = 'shape';
    shape.textContent = ARENAS[i].shape;
    const tag = document.createElement('span');
    tag.className = 'tag';
    b.append(shape, text, tag); // the words as a bare text node: Nibblers eats into it
    b.onclick = e => {
      if (Date.now() < timedOut) return; // a bomb went off (its cover blocks taps too)
      if (freeze.hit(b, e)) return; // the ice takes the tap until it shatters
      pick(i);
    };
    return b;
  }));
  shown = g.index;
}

function pick(choice: number) {
  const g = current;
  if (!g || g.step !== 'question' || myChoice.index === g.index) return;
  myChoice = { index: g.index, choice }; // show it at once; the server confirms or refuses
  paintAnswers(g);
  bombs?.calm(); // answered: the bombs go
  navigator.vibrate?.(30);
  socket.emit('player:answer', { index: g.index, choice }, r => {
    $('playError').textContent = r.ok ? '' : r.error;
    if (!r.ok && current?.index === g.index && current.step === 'question') {
      myChoice = { index: -1, choice: null };
      paintAnswers(current);
    }
  });
}

function paintAnswers(g: GameView) {
  const mine = myChoice.index === g.index ? myChoice.choice : null;
  const revealed = g.correct !== undefined;
  answerBtns.classList.toggle('locked', mine !== null || g.step !== 'question');
  answerBtns.classList.toggle('revealed', revealed);
  [...answerBtns.children].forEach((b, i) => {
    b.classList.toggle('mine', i === mine);
    b.classList.toggle('right', revealed && i === g.correct);
    (b as HTMLButtonElement).disabled = g.step !== 'question' || mine !== null;
    b.lastElementChild!.textContent = revealed && i === g.correct ? '✓' : i === mine ? 'you' : '';
  });
}

function renderGame(state: RoomState, g: GameView) {
  current = g;
  clockOffset = g.serverNow - Date.now();
  answerEndsAt = g.answerEndsAt;
  const id = me!.id;
  if (state.phase === 'over') return renderOver(state, g);

  if (shown !== g.index) { buildAnswers(g); $('playError').textContent = ''; }
  void wearDebuffs(g, g.debuffs[id] ?? {}, g.next[id] ?? {});
  $('qnum').textContent = `Question ${g.index + 1} of ${g.total}`;
  $('qcat').textContent = g.category;
  $('qtext').textContent = g.question;
  paintAnswers(g);

  const verdict = $('verdict');
  const mine = myChoice.index === g.index ? myChoice.choice : null;
  if (g.step === 'question') {
    verdict.className = 'card verdict';
    verdict.textContent = mine !== null ? 'Locked in. Watch the TV!' : '';
  } else {
    const gained = g.gained?.[id] ?? 0;
    const right = g.choices?.[id] === g.correct;
    verdict.className = `card verdict ${right ? 'good' : 'bad'}`;
    verdict.textContent = right ? `Correct! +${fmt(gained)}`
      : g.choices?.[id] == null ? `Too slow! It was ${ARENAS[g.correct!].shape} ${g.answers[g.correct!]}`
      : `Wrong! It was ${ARENAS[g.correct!].shape} ${g.answers[g.correct!]}`;
  }
  const score = g.scores[id] ?? 0;
  $('myScore').textContent = `${fmt(score)} points · ${ordinal(rankOf(g.scores, id))} of ${Object.keys(g.scores).length}`;
}

function renderOver(state: RoomState, g: GameView) {
  const id = me!.id;
  const rank = rankOf(g.scores, id);
  $('place').textContent = rank === 1 ? 'You won! 🏆' : `You came ${ordinal(rank)}`;
  $('finalScore').textContent = `${fmt(g.scores[id] ?? 0)} points`;
  const rows = [...state.players].sort((a, b) => (g.scores[b.id] ?? 0) - (g.scores[a.id] ?? 0)).map(p => {
    const li = document.createElement('li');
    li.textContent = `${p.name} · ${fmt(g.scores[p.id] ?? 0)}`;
    li.classList.toggle('me-row', p.id === id);
    return li;
  });
  $('standings').replaceChildren(...rows);
}

// ---- debuffs (DESIGN.md, Power Plays): they land with a question and last that question only ----
// Bottom up: Nibblers' bites on the cards, the ice, Gloop's goo, then Bomble's bombs over everything.
const cards = () => [...answerBtns.children] as HTMLElement[];
const gloop = gloopScreen(cards);
const freeze = freezeScreen(cards);
const nibblers = nibblersScreen(cards);
/** Bomble pulls in three.js, so it loads only once someone gets it. */
let bombs: BombleScreen | undefined;
let bombsLoading: Promise<BombleScreen> | undefined;
const BOMB_TIMEOUT_S = 2; // my stand-in (the lab's); the game's real one is still to be set
let timedOut = 0;
let worn = -1; // the question the debuffs were put on for
let barking = 0; // Bomble stacks barking between questions
function loadBombs() {
  return (bombsLoading ??= import('./bomble.ts').then(m => (bombs = m.bombleScreen({
    timeout: BOMB_TIMEOUT_S,
    onHit: () => { timedOut = Date.now() + BOMB_TIMEOUT_S * 1000; },
  }))));
}

async function wearDebuffs(g: GameView, on: Debuffs, next: Debuffs) {
  if (g.step === 'question' && worn !== g.index) {
    worn = g.index;
    barking = 0;
    const answered = myChoice.index === g.index;
    nibblers.set(on.nibblers ?? 0);
    nibblers.cover();
    freeze.set(answered ? 0 : on.freeze ?? 0);
    freeze.cover();
    gloop.set(answered ? 0 : on.gloop ?? 0);
    gloop.cover();
    if (on.bomble) {
      const b = await loadBombs();
      if (worn !== g.index || current?.step !== 'question') return; // it moved on while three.js loaded
      b.set(on.bomble);
      if (answered) b.calm(); else b.drop();
    } else bombs?.set(0);
  } else if (g.step !== 'question') {
    if (worn === g.index) liftDebuffs();
    // Bomble given for the next question: its dogs bark here between questions.
    const want = next.bomble ?? 0;
    if (want === barking) return;
    barking = want;
    if (want) (await loadBombs()).set(want);
    else bombs?.set(0);
  }
}

function liftDebuffs() {
  worn = -1;
  bombs?.stop();
  gloop.clear();
  freeze.clear();
  nibblers.clear();
}

socket.on('game:mine', m => {
  myChoice = m;
  if (current) paintAnswers(current);
});

// The timer bar runs on the server's clock, so every phone and the TV agree on when time is up.
(function tickTimer() {
  const left = current?.step === 'question' ? Math.max(0, answerEndsAt - (Date.now() + clockOffset)) : 0;
  $('timerBar').style.transform = `scaleX(${left / ANSWER_MS})`;
  requestAnimationFrame(tickTimer);
})();

// On every (re)connect, take our seat back with the saved token.
socket.on('connect', () => {
  $('banner').hidden = true;
  const seat = session.get<Seat>('kip.seat');
  if (seat) join(seat.code, seat.name, seat.token);
});
socket.on('disconnect', () => { $('banner').hidden = false; });
