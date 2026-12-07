// Phone lab app (/phone-lab.html, dev only, landscape): a mock answer screen in the TV-tray look, with Bomble's bombs
// and Gloop's goo over it, to try every phone debuff in one go. Open it on a phone on the same Wi-Fi
// (http://<the PC's address>:3000/phone-lab.html). The 2 s timeout on a touched bomb is only the lab's stand-in.
import { bombleScreen, bombsFor } from './bomble.ts';
import { gloopScreen } from './gloop.ts';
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
  b.onclick = () => {
    if (!open || Date.now() < out || answers.classList.contains('locked')) return;
    b.classList.add('picked');
    answers.classList.add('locked');
    status.textContent = 'Locked in. Eyes on the TV!'; // the phone never shows right or wrong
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

let n = 1, g = 1, clock: ReturnType<typeof setInterval> | undefined;
const show = () => {
  screen.set(n);
  $('count').textContent = n ? `${n} Bomble · ${bombsFor(n)} bombs` : 'No Bomble';
  $('gcount').textContent = g ? `${g} Gloop` : 'No Gloop';
};
$('less').onclick = () => { n = Math.max(0, n - 1); show(); };
$('more').onclick = () => { n = Math.min(5, n + 1); show(); };
$('gless').onclick = () => { g = Math.max(0, g - 1); show(); };
$('gmore').onclick = () => { g = Math.min(4, g + 1); show(); };
$('drop').onclick = () => {
  for (const o of answers.children) o.classList.remove('picked');
  answers.classList.remove('locked');
  open = true;
  status.textContent = g ? 'Rub the goo off, tap to answer.' : n ? 'Watch out for the bombs.' : 'Pick an answer.';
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
  show();
  gloop.clear();
  status.textContent = text;
}
$('stop').onclick = () => end('Question over. The dogs bark again until the next one.');
show();

// Tilt check (DESIGN.md, the sensor debuffs' go/no-go): can the page read the tilt sensor, and how often does it
// update? Needs HTTPS; iPhones also ask once.
$('tilt').onclick = async () => {
  const box = $('sensor');
  box.hidden = false;
  if (!isSecureContext) { box.textContent = 'Not HTTPS: no sensors here.\nOpen https://<PC>:3443/phone-lab.html'; return; }
  const DOE = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?(): Promise<string> };
  if (DOE.requestPermission && await DOE.requestPermission().catch(() => 'denied') !== 'granted') {
    box.textContent = 'Motion access refused.'; return;
  }
  let n = 0, last: DeviceOrientationEvent | null = null, hz = 0;
  addEventListener('deviceorientation', e => { n++; last = e; });
  setInterval(() => { hz = n; n = 0; }, 1000);
  const f = (v: number | null | undefined) => (v == null ? '  --' : v.toFixed(0).padStart(4)) + '°';
  setInterval(() => {
    const e = last;
    box.textContent = !e ? 'Waiting for the sensor…' :
      `HTTPS ✓  ${hz} updates/s
roll ${f(e.gamma)}  tilt ${f(e.beta)}  yaw ${f(e.alpha)}`;
  }, 100);
};

Object.assign(window, { phoneLab: { screen, gloop } });
