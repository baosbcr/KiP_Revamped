// Gloop on the phone (DESIGN.md, Gloop): flat green goo covers every answer card as the question shows, even at one
// stack. Rub it off with a finger to read the answers. Each stack is one more coat, a shade deeper, and a rub takes
// off the top coat first. You don't have to wipe a card clean to answer it: a touch that moves is a rub, and a short
// touch that stays put picks the card under it, goo or not. Rubbing squelches (on the phone only; the debuff sound rule).
import { sharedAudio, soundOut } from '../bomble-sounds.ts';

const COAT = [['#6ddc72', '#57cc61'], ['#4fc45a', '#3fb14b'], ['#38a845', '#2d933a'], ['#2c9139', '#227a2d']];
const TAP = 10; // CSS px a touch may move and still be a tap

export type GloopScreen = { set(stacks: number): void; cover(): void; clear(): void; readonly stacks: number };

/** `cards` gives the answer elements to cover (looked up on every cover, so they can be rebuilt). */
export function gloopScreen(cards: () => HTMLElement[]): GloopScreen {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:40;pointer-events:none;touch-action:none';
  document.body.append(canvas);
  const cx = canvas.getContext('2d')!;
  let stacks = 0, layers: HTMLCanvasElement[] = [], on = false, dpr = 1;

  /** One card's goo: its rectangle, grown a little, with a smooth wobbly edge and a drip or two off the bottom. */
  function goo(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const m = 10 * dpr, X = x - m, Y = y - m, Wd = w + 2 * m, Ht = h + 2 * m, per = 2 * (Wd + Ht), n = 120;
    const ph = [Math.random() * 7, Math.random() * 7, Math.random() * 7], amp = 4 * dpr;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      let d = (i / n) * per, px: number, py: number, nx = 0, ny = 0;
      if (d < Wd) { px = X + d; py = Y; ny = -1; }
      else if ((d -= Wd) < Ht) { px = X + Wd; py = Y + d; nx = 1; }
      else if ((d -= Ht) < Wd) { px = X + Wd - d; py = Y + Ht; ny = 1; }
      else { d -= Wd; px = X; py = Y + Ht - d; nx = -1; }
      const t = (i / n) * Math.PI * 2;
      const o = amp * (Math.sin(t * 5 + ph[0]) + 0.6 * Math.sin(t * 11 + ph[1]) + 0.35 * Math.sin(t * 23 + ph[2]));
      g.lineTo(px + nx * o, py + ny * o);
    }
    g.closePath();
    g.fill();
    for (let k = 0; k < 2; k++) if (Math.random() < 0.7) {
      const dx = X + Wd * (0.15 + Math.random() * 0.7), dl = h * (0.12 + Math.random() * 0.2), dw = h * 0.1;
      g.beginPath();
      g.roundRect(dx - dw / 2, Y + Ht - dw, dw, dl + dw, dw / 2);
      g.fill();
    }
  }

  function cover() {
    if (!stacks) return clear();
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    // Each coat is its own layer: a rub wipes the top one, then the next shows through.
    layers = Array.from({ length: stacks }, (_, k) => {
      const c = document.createElement('canvas');
      c.width = canvas.width; c.height = canvas.height;
      const g = c.getContext('2d', { willReadFrequently: true })!, [hi, lo] = COAT[Math.min(k, COAT.length - 1)];
      for (const card of cards()) {
        const b = card.getBoundingClientRect(), x = b.left * dpr, y = b.top * dpr, w = b.width * dpr, h = b.height * dpr;
        const grd = g.createLinearGradient(0, y, 0, y + h);
        grd.addColorStop(0, hi); grd.addColorStop(1, lo);
        g.fillStyle = grd;
        goo(g, x, y, w, h);
        g.fillStyle = '#ffffff40'; // a soft wet shine
        g.beginPath(); g.ellipse(x + w * 0.3, y + h * 0.22, w * 0.18, h * 0.07, -0.08, 0, 7); g.fill();
      }
      return c;
    });
    on = true;
    canvas.style.pointerEvents = 'auto';
    paint();
  }

  function clear() {
    on = false;
    layers = [];
    canvas.style.pointerEvents = 'none';
    cx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function paint() {
    cx.clearRect(0, 0, canvas.width, canvas.height);
    for (const l of layers) cx.drawImage(l, 0, 0);
  }

  let rubbed = 0;
  function rub(x: number, y: number) {
    const X = x * dpr, Y = y * dpr;
    const top = [...layers].reverse().find(l => l.getContext('2d')!.getImageData(X | 0, Y | 0, 1, 1).data[3] > 20);
    if (!top) return;
    const g = top.getContext('2d')!;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.beginPath(); g.arc(X, Y, Math.min(innerWidth, innerHeight) * 0.075 * dpr, 0, 7); g.fill();
    g.globalCompositeOperation = 'source-over';
    paint();
    if (performance.now() - rubbed > 90) { rubbed = performance.now(); squelch(); }
  }

  // A touch that moves is a rub; a short one that stays put goes through to the card under it.
  let down: { x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener('pointerdown', e => {
    down = { x: e.clientX, y: e.clientY, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine without */ }
  });
  canvas.addEventListener('pointermove', e => {
    if (!down || !on) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP) down.moved = true;
    if (!down.moved) return;
    const pts = e.getCoalescedEvents?.() ?? [];
    for (const p of pts.length ? pts : [e]) rub(p.clientX, p.clientY); // every point of a fast swipe
  });
  canvas.addEventListener('pointerup', e => {
    if (down && !down.moved) {
      canvas.style.pointerEvents = 'none';
      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      canvas.style.pointerEvents = on ? 'auto' : 'none';
      under?.closest('button')?.click();
    }
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  addEventListener('resize', () => { if (on) cover(); }); // turning the phone redraws the goo (wiped bits come back)

  return {
    set(n: number) { stacks = Math.max(0, n); },
    cover,
    clear,
    get stacks() { return stacks; },
  };
}

// A squelch: a short burst of filtered noise, pitch and length varied so a long rub doesn't buzz.
let noise: AudioBuffer | undefined;
function squelch() {
  const a = sharedAudio();
  if (a.state !== 'running') return;
  if (!noise) {
    noise = a.createBuffer(1, a.sampleRate * 0.3, a.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource(), band = a.createBiquadFilter(), gain = a.createGain(), now = a.currentTime;
  const len = 0.06 + Math.random() * 0.06;
  src.buffer = noise;
  band.type = 'bandpass';
  band.Q.value = 3;
  band.frequency.setValueAtTime(350 + Math.random() * 300, now);
  band.frequency.exponentialRampToValueAtTime(900 + Math.random() * 500, now + len); // the wet upward "shlup"
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.35, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, now + len);
  src.connect(band).connect(gain).connect(soundOut());
  src.start(now, Math.random() * 0.15, len);
}
