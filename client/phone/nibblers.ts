// Nibblers on the phone (DESIGN.md, Nibblers): rats have eaten letters out of every answer, so you have to guess the
// words; it hurts getting it right, not just speed. The letters are already gone when the question shows (eaten
// live, fast readers would beat the rats), leaving a gap with crumbs; spaces stay, so word lengths still show, and
// every word keeps at least one letter. More stacks eat more. As the question shows, rats (seen from
// above, at random spots; 4, then 3 more per stack) are caught the instant it's revealed: they bolt off in random directions, zigzagging (João,
// 2026-12-13). Bottom layer: the bites are on the card itself, under Freeze's ice and Gloop's goo; the rats run under
// them too.

/** Share of the letters eaten, by stacks (suggestion: 30%, 45%, 55%, 65%). */
export const eatenFor = (stacks: number) => (stacks <= 0 ? 0 : [0.3, 0.45, 0.55, 0.65][Math.min(stacks, 4) - 1]);

/** Rats caught on the screen as the question shows, by stacks (suggestion: 4, then 3 more per stack). */
export const ratsFor = (stacks: number) => (stacks <= 0 ? 0 : 4 + 3 * (stacks - 1));

export type NibblersScreen = { set(stacks: number): void; cover(): void; clear(): void; readonly stacks: number };

// A rat seen from above, nose pointing right (it's turned to face where it runs).
const RAT = `<svg viewBox="0 0 96 44" width="96" height="44" aria-hidden="true">
  <path class="tail" d="M26 22 C16 22 13 33 2 29" fill="none" stroke="#e9a3a8" stroke-width="3.2" stroke-linecap="round"/>
  <g class="feet" fill="#e9a3a8"><ellipse cx="36" cy="10" rx="4" ry="2.6"/><ellipse cx="36" cy="34" rx="4" ry="2.6"/>
    <ellipse cx="60" cy="11" rx="3.4" ry="2.3"/><ellipse cx="60" cy="33" rx="3.4" ry="2.3"/></g>
  <ellipse cx="46" cy="22" rx="22" ry="12.5" fill="#8d929b"/>
  <ellipse cx="44" cy="20" rx="15" ry="6.5" fill="#a3a8b0"/>
  <path d="M60 13 Q76 15 86 22 Q76 29 60 31 Z" fill="#8d929b"/>
  <circle cx="64" cy="12.5" r="5.2" fill="#8d929b"/><circle cx="64" cy="12.5" r="3" fill="#e9a3a8"/>
  <circle cx="64" cy="31.5" r="5.2" fill="#8d929b"/><circle cx="64" cy="31.5" r="3" fill="#e9a3a8"/>
  <circle cx="74" cy="18.3" r="1.5" fill="#1f1d1a"/><circle cx="74" cy="25.7" r="1.5" fill="#1f1d1a"/>
  <circle cx="86.5" cy="22" r="2.4" fill="#e9a3a8"/>
  <path d="M83 19 l8 -5 M83 25 l8 5 M83 20.5 l9 -1.5 M83 23.5 l9 1.5" stroke="#5b5f66" stroke-width=".7"/>
</svg>`;

export function nibblersScreen(cards: () => HTMLElement[]): NibblersScreen {
  let stacks = 0;
  const saved = new Map<HTMLElement, { node: Text; text: string; words: HTMLElement }>();
  const timers: ReturnType<typeof setTimeout>[] = [];

  const style = document.createElement('style');
  style.textContent = `
    .nib-words { white-space: pre-wrap; }
    .nib { color: transparent; position: relative; }
    .nib::after { content: ''; position: absolute; left: 15%; right: 15%; bottom: .12em; height: 4px;
      background: radial-gradient(circle, #b98d4e 45%, transparent 50%) 0 0 / 5px 4px repeat-x; opacity: .8; }
    .rat { position: fixed; z-index: 30; pointer-events: none; }
    .rat svg { display: block; }
    .rat.chew svg { animation: nib-chew .1s ease-in-out infinite alternate; transform-origin: 46px 22px; }
    .rat.run svg { animation: nib-run .08s linear infinite alternate; transform-origin: 46px 22px; }
    .rat.run .feet { animation: nib-feet .08s linear infinite alternate; }
    .rat .tail { animation: nib-tail .35s ease-in-out infinite alternate; transform-origin: 26px 22px; }
    @keyframes nib-chew { to { transform: translateX(1.5px); } }
    @keyframes nib-run { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }
    @keyframes nib-feet { to { transform: translateX(3px); } }
    @keyframes nib-tail { from { transform: rotate(10deg); } to { transform: rotate(-12deg); } }`;
  document.head.append(style);

  /** Which letters go: a share of each answer's letters, never a space, and each word keeps at least one. */
  function eat(text: string, share: number) {
    const words: number[][] = [];
    let cur: number[] = [];
    [...text].forEach((ch, i) => { if (/\s/.test(ch)) { if (cur.length) words.push(cur); cur = []; } else cur.push(i); });
    if (cur.length) words.push(cur);
    const letters = words.flat(), want = Math.round(letters.length * share), gone = new Set<number>();
    const left = new Map(words.map(w => [w, w.length]));
    for (const i of letters.sort(() => Math.random() - 0.5)) {
      if (gone.size >= want) break;
      const w = words.find(w => w.includes(i))!;
      if (left.get(w)! <= 1) continue;
      gone.add(i);
      left.set(w, left.get(w)! - 1);
    }
    return gone;
  }

  function cover() {
    clear();
    if (!stacks) return;
    for (const card of cards()) {
      const node = [...card.childNodes].reverse().find((n): n is Text => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
      if (!node) continue;
      const text = node.textContent!, gone = eat(text, eatenFor(stacks));
      const words = document.createElement('span');
      words.className = 'nib-words';
      const esc = (ch: string) => ch.replace('&', '&amp;').replace('<', '&lt;');
      words.innerHTML = [...text].map((ch, i) => (gone.has(i) ? `<span class="nib">${esc(ch)}</span>` : esc(ch))).join('');
      node.replaceWith(words);
      saved.set(card, { node, text, words });
    }
    for (let i = 0; i < ratsFor(stacks); i++) rat(); // more stacks, more rats
  }

  /** A rat caught somewhere on the screen the instant the question shows: it bolts in a random direction, zigzagging. */
  function rat() {
    const r = document.createElement('div'), RW = 96, RH = 44;
    r.className = 'rat run';
    r.innerHTML = RAT;
    const x = RW / 2 + Math.random() * (innerWidth - RW), y = RH + Math.random() * (innerHeight - 2 * RH);
    const ang = Math.random() * Math.PI * 2, far = Math.hypot(innerWidth, innerHeight) + RW;
    Object.assign(r.style, { left: `${x - RW / 2}px`, top: `${y - RH / 2}px` });
    document.body.append(r);
    // A panicked zigzag: each leg swerves sideways and the rat swings to face where it's heading.
    const legs = 5, frames: Keyframe[] = [];
    let px = 0, py = 0;
    for (let k = 0; k <= legs; k++) {
      const t = k / legs, side = k === 0 || k === legs ? 0 : (Math.random() - 0.5) * 110;
      const nx = Math.cos(ang) * far * t - Math.sin(ang) * side, ny = Math.sin(ang) * far * t + Math.cos(ang) * side;
      const head = k === 0 ? ang + (Math.random() - 0.5) * 1.2 : Math.atan2(ny - py, nx - px);
      frames.push({ transform: `translate(${nx}px, ${ny}px) rotate(${(head * 180) / Math.PI}deg) scale(${k === 0 ? 1.2 : 1})`, offset: t });
      px = nx; py = ny;
    }
    const dur = (far / (1900 + Math.random() * 700)) * 1000; // fast: well under a second to clear the screen
    r.animate(frames, { duration: dur, delay: Math.random() * 60, easing: 'cubic-bezier(.3,.6,.6,1)', fill: 'both' });
    timers.push(setTimeout(() => r.remove(), dur + 120));
  }

  function clear() {
    for (const t of timers) clearTimeout(t);
    timers.length = 0;
    for (const [card, { node, text, words }] of saved) {
      node.textContent = text;
      words.replaceWith(node);
    }
    for (const r of document.querySelectorAll('.rat')) r.remove();
    saved.clear();
  }

  return {
    set(n: number) { stacks = Math.max(0, n); },
    cover,
    clear,
    get stacks() { return stacks; },
  };
}
