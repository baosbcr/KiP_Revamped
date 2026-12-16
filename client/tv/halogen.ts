// Halogen seven-segment digits (DESIGN.md, Open questions: score readouts): yellow on near-black, the unlit segments
// faintly showing, like an early digital display. Drawn on a 2D canvas, for the score strip and the alarm clocks.
export const HAL = '#ffc21a', HAL_OFF = '#3a2a08', HAL_BG = '#120c03';

const SEGS: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
  '-': 'g', ' ': '',
};

/**
 * As the clocks show a question's result: 880, -360, 0. Only what seven segments can draw (João, 2026-12-16): a minus
 * is the middle bar, but there's no plus.
 */
export const signed = (v: number) => `${Math.round(v)}`;

/** Cell width per digit height, and the gap between cells. */
const CELL = 0.56, GAP = 0.2, PAD = 0.28;

/** Canvas size (in px) for `cells` digits `h` px tall, with the panel's padding. */
export function readoutSize(cells: number, h: number) {
  return { w: Math.ceil(cells * h * CELL + (cells - 1) * h * GAP + 2 * h * PAD), h: Math.ceil(h * (1 + 2 * PAD)) };
}

/**
 * Draws `text` right-aligned into `cells` digits filling the canvas. `ghost`: show the unlit segments. `dim` lowers the
 * lit segments (a penalty's blink).
 */
export function drawReadout(c: HTMLCanvasElement, text: string, cells: number, o: { ghost?: boolean; dim?: boolean } = {}) {
  const ctx = c.getContext('2d')!;
  const h = c.height / (1 + 2 * PAD), pad = h * PAD, w = h * CELL, t = h * 0.13, v = h / 2 - 1.5 * t;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = HAL_BG;
  roundRect(ctx, 0, 0, c.width, c.height, h * 0.22);
  ctx.fill();
  const cellsText = (' '.repeat(Math.max(0, cells - text.length)) + text).slice(-cells);
  [...cellsText].forEach((ch, k) => {
    const x = pad + k * (w + h * GAP), y = pad;
    const R: Record<string, [number, number, number, number]> = {
      a: [x + t, y, w - 2 * t, t], b: [x + w - t, y + t, t, v], c: [x + w - t, y + h / 2 + t / 2, t, v],
      d: [x + t, y + h - t, w - 2 * t, t], e: [x, y + h / 2 + t / 2, t, v], f: [x, y + t, t, v],
      g: [x + t, y + h / 2 - t / 2, w - 2 * t, t],
    };
    const on = SEGS[ch] ?? '';
    for (const s of 'abcdefg') {
      const lit = on.includes(s);
      if (!lit && o.ghost === false) continue;
      seg(ctx, R[s], lit ? (o.dim ? HAL_OFF : HAL) : HAL_OFF, lit && !o.dim, t);
    }
  });
}

function seg(ctx: CanvasRenderingContext2D, [x, y, w, h]: number[], fill: string, glow: boolean, t: number) {
  ctx.save();
  ctx.fillStyle = fill;
  if (glow) { ctx.shadowColor = HAL; ctx.shadowBlur = t * 0.9; }
  roundRect(ctx, x, y, w, h, t / 2);
  ctx.fill();
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
