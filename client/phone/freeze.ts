// Freeze on the phone (DESIGN.md, Freeze): every answer card is encased in its own block of ice as the question shows.
// Tap a card to crack its ice; after enough taps it shatters and the next tap answers. Each stack makes the ice
// thicker: more taps to break, and frostier to read through. The cracks spread from where you tap. Tinks and the
// shatter play on the phone only (the debuff sound rule). Layers, bottom up: card, ice, Gloop's goo, Bomble's bombs.
// So with Gloop you rub the goo off first (90% of the card), then taps go through to break the ice.
import { sharedAudio, soundOut } from '../bomble-sounds.ts';

/** Taps to shatter one card's ice, by stacks (suggestion: 3, then 2 more per stack). */
export const tapsFor = (stacks: number) => (stacks <= 0 ? 0 : 3 + 2 * (stacks - 1));

export type FreezeScreen = {
  set(stacks: number): void;
  cover(): void;
  clear(): void;
  /** A tap on a card: true if its ice took the tap (so it must not answer). */
  hit(card: HTMLElement, e?: MouseEvent): boolean;
  readonly stacks: number;
};

const SVG = 'http://www.w3.org/2000/svg';

export function freezeScreen(cards: () => HTMLElement[]): FreezeScreen {
  let stacks = 0;
  const left = new Map<HTMLElement, number>(); // taps still needed, per card
  const iceOf = new Map<HTMLElement, HTMLElement>(); // each card's block (over the card, under Gloop's goo)
  const M = 9; // the block is this much bigger than its card all round, covering the gold frame
  const place = (card: HTMLElement, ice: HTMLElement) => {
    const r = card.getBoundingClientRect();
    Object.assign(ice.style, { left: `${r.left - M}px`, top: `${r.top - M}px`, width: `${r.width + 2 * M}px`, height: `${r.height + 2 * M}px` });
  };
  addEventListener('resize', () => iceOf.forEach((ice, card) => place(card, ice)));

  const style = document.createElement('style');
  style.textContent = `
    .ice { position: fixed; border-radius: 15px; z-index: 35; touch-action: none; overflow: hidden;
      background: linear-gradient(160deg, #f4fdff6c 0%, #c9eefb3a 35%, #a6dcf23a 70%, #d8f4ff5a 100%);
      box-shadow: inset 0 0 0 2px #ffffffcc, inset 0 0 12px #ffffffb3, inset 0 -6px 14px #7cc3e040, 0 3px 10px #3a8fb455;
      }
    .ice::before { content: ''; position: absolute; left: 8%; top: 10%; width: 34%; height: 16%; border-radius: 50%;
      background: #ffffff99; transform: rotate(-8deg); filter: blur(3px); }
    .ice::after { content: ''; position: absolute; right: 9%; bottom: 14%; width: 14%; height: 7%; border-radius: 50%;
      background: #ffffff77; transform: rotate(-8deg); filter: blur(2px); }
    .ice canvas, .ice svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .shard { position: fixed; z-index: 45; pointer-events: none; background: linear-gradient(150deg, #ffffffee, #a6dcf2cc);
      box-shadow: inset 0 0 0 1px #fff; transition: transform .55s cubic-bezier(.2,.6,.4,1), opacity .55s ease-in; }`;
  document.head.append(style);

  function cover() {
    clear();
    if (!stacks) return;
    for (const card of cards()) {
      const ice = document.createElement('div');
      ice.className = 'ice';
      // Thicker ice per stack: frostier, so the words read less well (but never hidden: that's Gloop's job).
      const frost = `blur(${0.5 + (stacks - 1) * 0.5}px)`; // only a touch at 1 stack: the words read clearly
      ice.style.setProperty('backdrop-filter', frost);
      ice.style.setProperty('-webkit-backdrop-filter', frost);
      place(card, ice);
      document.body.append(ice);
      ice.append(texture(ice.clientWidth, ice.clientHeight), document.createElementNS(SVG, 'svg'));
      ice.addEventListener('pointerdown', e => hit(card, e)); // without goo on top, the block takes the taps itself
      iceOf.set(card, ice);
      left.set(card, tapsFor(stacks));
    }
  }

  /**
   * The block's look, drawn fresh per card so no two match (after KiP's ice): deeper teal patches and pale clouds
   * inside, frosty white specks crowding the rim, near-vertical fracture lines, a few bubbles. The middle band, where
   * the words are, is kept the lightest.
   */
  function texture(w: number, h: number) {
    const c = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1);
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext('2d')!, R = Math.random;
    g.scale(dpr, dpr);
    const quiet = (y: number) => 1 - 0.6 * Math.exp(-(((y / h) - 0.5) ** 2) / 0.02); // less texture over the words
    const blob = (x: number, y: number, r: number, col: string) => {
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, col); grd.addColorStop(1, col.slice(0, 7) + '00');
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(x, y, r * (1 + R()), r * (0.5 + R() * 0.5), R() * 3, 0, 7); g.fill();
    };
    for (let i = 0; i < 9; i++) { const y = R() * h; blob(R() * w, y, h * (0.2 + R() * 0.35), `#2f8fb8${Math.round(0x2a * quiet(y) + 8).toString(16).padStart(2, '0')}`); }
    for (let i = 0; i < 7; i++) { const y = R() * h; blob(R() * w, y, h * (0.15 + R() * 0.3), `#ffffff${Math.round(0x40 * quiet(y) + 8).toString(16).padStart(2, '0')}`); }
    // Fracture lines: mostly upright, a little crooked, some faint.
    g.lineCap = 'round';
    for (let i = 0; i < 6 + R() * 5; i++) {
      let x = R() * w, y = R() < 0.5 ? 0 : R() * h * 0.5;
      const end = y + h * (0.3 + R() * 0.7), a = 0.25 + R() * 0.45;
      g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 0.6 + R() * 1.4;
      g.beginPath(); g.moveTo(x, y);
      while (y < end) { y += 6 + R() * 10; x += (R() - 0.5) * 6; g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 4; i++) { // a few long diagonal streaks
      const x = R() * w, y = R() * h, l = w * (0.15 + R() * 0.25), a = -0.4 + R() * 0.3;
      g.strokeStyle = `rgba(255,255,255,${0.15 + R() * 0.25})`; g.lineWidth = 1 + R() * 3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    // Frost: specks thickest at the rim, fading inwards.
    const rim = Math.min(w, h) * 0.22;
    for (let i = 0; i < (w * h) / 18; i++) {
      const x = R() * w, y = R() * h, d = Math.min(x, y, w - x, h - y);
      if (R() > Math.exp(-d / (rim * 0.45))) continue;
      g.fillStyle = `rgba(255,255,255,${0.35 + R() * 0.5})`;
      const s = 0.6 + R() * 2.2;
      g.fillRect(x, y, s, s * (0.5 + R()));
    }
    for (let i = 0; i < 10; i++) { // bubbles
      const y = R() * h;
      if (quiet(y) < 0.6) continue;
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 0.8;
      g.beginPath(); g.arc(R() * w, y, 1 + R() * 3.5, 0, 7); g.stroke();
    }
    return c;
  }

  function clear() {
    for (const ice of iceOf.values()) ice.remove();
    iceOf.clear();
    left.clear();
  }

  /**
   * A crack from (x, y). `p` is how far along the block is (0 = first tap, near 1 = the tap before it breaks), and
   * everything grows with it, so many stacks feel like a build-up: early taps leave a small star; later ones send
   * longer, thicker, branching cracks right across the block, ringed like a spider web, while the ice clouds over.
   */
  function crack(ice: HTMLElement, x: number, y: number, p: number) {
    const svg = ice.querySelector('svg')!, w = ice.clientWidth, h = ice.clientHeight, R = Math.random;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const reach = Math.hypot(w, h) * (0.1 + 0.9 * p ** 1.3);
    const arms = 3 + Math.round(5 * p), wide = 1 + 2.2 * p;
    const line = (d: string, k = 1) => {
      for (const [stroke, width, op] of [['#ffffff', 2.4 * wide * k, 0.85], ['#3f8db3', wide * k, 0.9]] as const) {
        const el = document.createElementNS(SVG, 'path');
        el.setAttribute('d', d); el.setAttribute('fill', 'none'); el.setAttribute('stroke', stroke);
        el.setAttribute('stroke-width', String(width)); el.setAttribute('stroke-linecap', 'round');
        el.setAttribute('stroke-linejoin', 'round'); el.setAttribute('opacity', String(op));
        svg.append(el);
      }
    };
    const path = (x0: number, y0: number, ang: number, len: number, k: number, depth: number) => {
      let px = x0, py = y0, d = `M${x0.toFixed(1)},${y0.toFixed(1)}`;
      const steps = 4 + Math.floor(R() * 4), pts: [number, number][] = [];
      for (let i = 0; i < steps; i++) {
        ang += (R() - 0.5) * 0.8;
        px += Math.cos(ang) * len / steps; py += Math.sin(ang) * len / steps;
        d += ` L${px.toFixed(1)},${py.toFixed(1)}`;
        pts.push([px, py]);
        // Later cracks fork: a thinner branch splits off now and then.
        if (depth < 2 && R() < 0.15 + 0.45 * p) path(px, py, ang + (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.6), len * (0.3 + R() * 0.3), k * 0.6, depth + 1);
      }
      line(d, k);
      return pts;
    };
    const spokes = Array.from({ length: arms }, (_, i) =>
      path(x, y, (i / arms) * Math.PI * 2 + R() * 0.7, reach * (0.55 + R() * 0.6), 1, 0));
    // Past halfway, the arms are joined by jagged rings: the web that says it's about to go.
    if (p > 0.45) for (const f of p > 0.75 ? [0.35, 0.7] : [0.45]) {
      const ring = spokes.map(pt => pt[Math.min(pt.length - 1, Math.floor(pt.length * f))]);
      line('M' + ring.map(([a, b]) => `${(a + (R() - 0.5) * 6).toFixed(1)},${(b + (R() - 0.5) * 6).toFixed(1)}`).join(' L') + ' Z', 0.55);
    }
    // The ice clouds over as it weakens.
    let fog = svg.querySelector<SVGRectElement>('rect.fog');
    if (!fog) {
      fog = document.createElementNS(SVG, 'rect');
      fog.classList.add('fog');
      fog.setAttribute('width', '100%'); fog.setAttribute('height', '100%'); fog.setAttribute('fill', '#ffffff');
      svg.prepend(fog);
    }
    fog.setAttribute('opacity', String(0.22 * p));
    // It shudders, harder each time, and chips fly off where you hit.
    const amp = 1 + 5 * p;
    ice.animate([{ transform: 'none' }, { transform: `translate(${-amp}px, ${amp * 0.4}px) rotate(${-amp * 0.15}deg)` },
      { transform: `translate(${amp * 0.8}px, ${-amp * 0.3}px) rotate(${amp * 0.12}deg)` }, { transform: 'none' }],
      { duration: 90 + 140 * p, easing: 'ease-out' });
    const b = ice.getBoundingClientRect();
    for (let i = 0; i < Math.round(1 + 5 * p); i++) chip(b.left + x, b.top + y, 4 + R() * (6 + 10 * p));
  }

  /** A small chip of ice flicked off at the tap. */
  function chip(x: number, y: number, size: number) {
    const s = document.createElement('div'), R = Math.random;
    s.className = 'shard';
    s.style.cssText += `left:${x}px;top:${y}px;width:${size}px;height:${size * (0.5 + R())}px;` +
      `clip-path:polygon(${[0, 1, 2].map(() => `${R() * 100}% ${R() * 100}%`).join(',')})`;
    document.body.append(s);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      s.style.transform = `translate(${(R() - 0.5) * 90}px, ${30 + R() * 70}px) rotate(${(R() - 0.5) * 400}deg)`;
      s.style.opacity = '0';
    }));
    setTimeout(() => s.remove(), 650);
  }

  /** The ice bursts into shards that fly out and fall. */
  function shatter(card: HTMLElement, ice: HTMLElement) {
    const b = ice.getBoundingClientRect();
    ice.remove();
    iceOf.delete(card);
    for (let i = 0; i < 14; i++) {
      const s = document.createElement('div'), size = 10 + Math.random() * 26;
      const x = b.left + Math.random() * b.width, y = b.top + Math.random() * b.height;
      s.className = 'shard';
      s.style.cssText += `left:${x}px;top:${y}px;width:${size}px;height:${size * (0.5 + Math.random())}px;` +
        `clip-path:polygon(${[0, 1, 2].map(() => `${Math.random() * 100}% ${Math.random() * 100}%`).join(',')})`;
      document.body.append(s);
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const dx = (x - cx) * 0.6 + (Math.random() - 0.5) * 60, dy = (y - cy) * 0.4 + 80 + Math.random() * 120;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        s.style.transform = `translate(${dx}px, ${dy}px) rotate(${(Math.random() - 0.5) * 540}deg)`;
        s.style.opacity = '0';
      }));
      setTimeout(() => s.remove(), 650);
    }
    left.delete(card);
  }

  function hit(card: HTMLElement, e?: MouseEvent) {
    const n = left.get(card);
    if (!n) return false;
    const ice = iceOf.get(card);
    if (!ice) { left.delete(card); return false; }
    const r = ice.getBoundingClientRect();
    // A tap without a position: crack from somewhere near the middle.
    const real = e && (e.clientX || e.clientY);
    const x = real ? e!.clientX - r.left : r.width * (0.3 + Math.random() * 0.4);
    const y = real ? e!.clientY - r.top : r.height * (0.3 + Math.random() * 0.4);
    if (n <= 1) { shatter(card, ice); smash(); navigator.vibrate?.(40); return true; }
    left.set(card, n - 1);
    const total = tapsFor(stacks), p = (total - n) / Math.max(1, total - 1); // 0 on the first tap, 1 on the last crack
    crack(ice, x, y, p);
    tink(p);
    navigator.vibrate?.(Math.round(10 + 35 * p));
    return true;
  }

  return {
    set(n: number) { stacks = Math.max(0, n); },
    cover,
    clear,
    hit,
    get stacks() { return stacks; },
  };
}

// Sounds, synthesized: a glassy tink per tap, and a crunchy shatter when it breaks.
let noise: AudioBuffer | undefined;
function noiseBuf(a: AudioContext) {
  if (!noise) {
    noise = a.createBuffer(1, a.sampleRate * 0.6, a.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noise;
}

function ping(a: AudioContext, at: number, freq: number, vol: number, len: number) {
  const o = a.createOscillator(), g = a.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  o.connect(g).connect(soundOut());
  o.start(at);
  o.stop(at + len + 0.02);
}

function tick(a: AudioContext, at: number, len: number, vol: number, hp: number) {
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noiseBuf(a);
  f.type = 'highpass';
  f.frequency.value = hp;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  src.connect(f).connect(g).connect(soundOut());
  src.start(at, Math.random() * 0.2, len);
}

/** A tap on the ice. `p` as in crack(): the tink drops in pitch and a creaking crunch grows under it. */
function tink(p = 0) {
  const a = sharedAudio();
  if (a.state !== 'running') return;
  const now = a.currentTime, f = (2400 + Math.random() * 900) * (1 - 0.35 * p);
  tick(a, now, 0.03, 0.4, 3000);
  ping(a, now, f, 0.18, 0.18);
  ping(a, now, f * 1.51, 0.08, 0.12);
  if (p > 0.2) tick(a, now + 0.01, 0.05 + 0.2 * p, 0.15 + 0.4 * p, 900 + 600 * (1 - p)); // the crunch
}

function smash() {
  const a = sharedAudio();
  if (a.state !== 'running') return;
  const now = a.currentTime;
  tick(a, now, 0.25, 0.6, 1800);
  for (let i = 0; i < 7; i++) ping(a, now + 0.02 + Math.random() * 0.25, 1800 + Math.random() * 2600, 0.08, 0.15);
}
