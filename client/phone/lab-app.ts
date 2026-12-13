// Phone lab app (/phone-lab.html, dev only, landscape): a mock answer screen in the TV-tray look, with Bomble's bombs
// and Gloop's goo over it, to try every phone debuff in one go. Open it on a phone on the same Wi-Fi
// (http://<the PC's address>:3000/phone-lab.html). The 2 s timeout on a touched bomb is only the lab's stand-in.
import { bombleScreen } from './bomble.ts';
import { gloopScreen } from './gloop.ts';
import { freezeScreen } from './freeze.ts';
import { nibblersScreen } from './nibblers.ts';
import { askFullscreen } from './fullscreen.ts';
import { phoneSettings } from './settings.ts';
import { ARENAS } from '../../shared/protocol.ts';

if (self === top) askFullscreen(); // not inside the PC's phone frame
phoneSettings();

const $ = (id: string) => document.getElementById(id)!;
const answers = $('answers'), status = $('status');
let out = 0; // timed out until (a bomb went off)
let open = false; // a question is on

answers.replaceChildren(...['Saturn', 'Jupiter', 'Uranus', 'Neptune'].map((text, i) => {
  const b = document.createElement('button');
  b.innerHTML = `<span class="sh" style="background:${ARENAS[i].color}">${ARENAS[i].shape}</span>`;
  b.append(text);
  b.onclick = e => {
    if (!open || Date.now() < out || answers.classList.contains('locked')) return;
    if (freeze.hit(b, e)) return; // the ice takes the tap until it shatters
    b.classList.add('picked');
    answers.classList.add('locked');
    status.textContent = 'Locked in. Eyes on the TV!'; // the phone never shows right or wrong
    screen.calm(); // answered: the bombs go (the dogs wait for the question's end)
  };
  return b;
}));
const cards = () => [...answers.children] as HTMLElement[];

const screen = bombleScreen({
  timeout: 2, // the lab's stand-in: the game decides the real one
  onHit: () => {
    out = Date.now() + 2000;
    status.textContent = 'BOOM! Timed out for 2 s.';
    setTimeout(() => { if (open) status.textContent = 'Back in.'; }, 2000);
  },
});
const gloop = gloopScreen(cards);
const freeze = freezeScreen(cards);
const nibblers = nibblersScreen(cards);

// The debuffs are set from the PC (GET /lab/debuffs?bomble=2&gloop=1&freeze=0, see server/index.ts). The lab polls
// them, so a Bomble set between questions starts its barks here without touching the phone.
let n = 0, g = 0, f = 0, r = 0, clock: ReturnType<typeof setInterval> | undefined;
async function poll() {
  try {
    const d = await (await fetch('/lab/debuffs', { cache: 'no-store' })).json();
    const changed = d.bomble !== n || d.gloop !== g || d.freeze !== f;
    n = d.bomble; g = d.gloop; f = d.freeze; r = d.nibblers ?? 0;
    if (changed && !open) screen.set(n); // mid-question changes wait for the next one
  } catch { /* the server restarting: try again next time */ }
}
setInterval(poll, 1500);
poll();

$('drop').onclick = async () => {
  await poll();
  for (const o of answers.children) o.classList.remove('picked');
  answers.classList.remove('locked');
  open = true;
  status.textContent = '';
  screen.set(n);
  freeze.set(f);
  nibblers.set(r);
  nibblers.cover(); // bottom up: the eaten letters on the cards,
  freeze.cover(); // the ice, with Gloop's goo over it
  gloop.set(g);
  gloop.cover();
  screen.drop();
  let left = 20;
  clearInterval(clock);
  $('clock').textContent = String(left);
  clock = setInterval(() => { $('clock').textContent = String(Math.max(0, --left)); if (left <= 0) end("Time's up. Eyes on the TV!"); }, 1000);
};
function end(text: string) {
  open = false;
  clearInterval(clock);
  screen.stop();
  screen.set(n);
  gloop.clear();
  freeze.clear();
  nibblers.clear();
  status.textContent = text;
}

Object.assign(window, { phoneLab: { screen, gloop, freeze, nibblers, end } });
