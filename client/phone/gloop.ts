// Gloop on the phone (DESIGN.md, Gloop): flat green goo covers every answer card as the question shows, even at one
// stack. Rub it off with a finger to read the answers. Each stack is one more coat, a shade deeper, and each pass of
// the finger takes off the top coat where it goes (back and forth works, no need to lift). A touch that moves is a rub;
// a short touch that stays put picks the card under it once 90% of that card is wiped clean (no blind picks).
// Rubbing is silent (João, 2026-12-13).

const COAT = [['#6ddc72', '#57cc61'], ['#4fc45a', '#3fb14b'], ['#38a845', '#2d933a'], ['#2c9139', '#227a2d']];
const TAP = 10; // CSS px a touch may move and still be a tap
const CLEAR = 0.9; // share of a card that must be wiped clean before a tap answers it
const BRUSH = 0.09; // the finger's wipe radius, as a share of the screen's short side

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

  // Per finger: its last point, so a swipe is one band and two fingers never join up.
  const lastAt = new Map<number, { x: number; y: number }>();
  /**
   * Wipes along the path from the finger's last point. It counts passes, not touches (João, 2026-12-16): every spot
   * the brush newly enters loses its top coat, so a swipe takes one coat off, and coming back over a cleared spot,
   * finger still down, takes the next. A spot the brush was already on (the disk at the last point) is the same
   * pass and loses nothing more.
   */
  function rub(x: number, y: number, finger: number) {
    const X = x * dpr, Y = y * dpr, r = BRUSH * Math.min(innerWidth, innerHeight) * dpr, from = lastAt.get(finger);
    if (from && Math.hypot(X - from.x, Y - from.y) < r * 0.15) return; // wait for a real step
    lastAt.set(finger, { x: X, y: Y });
    const ax = from?.x ?? X, ay = from?.y ?? Y;
    const x0 = Math.max(0, Math.floor(Math.min(ax, X) - r)), y0 = Math.max(0, Math.floor(Math.min(ay, Y) - r));
    const w = Math.min(canvas.width, Math.ceil(Math.max(ax, X) + r)) - x0, h = Math.min(canvas.height, Math.ceil(Math.max(ay, Y) + r)) - y0;
    if (w <= 0 || h <= 0) return;
    const data = layers.map(l => l.getContext('2d')!.getImageData(x0, y0, w, h));
    const dirty = layers.map(() => false);
    const dx = X - ax, dy = Y - ay, len2 = dx * dx + dy * dy, r2 = r * r;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = x0 + i + 0.5, py = y0 + j + 0.5;
      if (from && (px - ax) ** 2 + (py - ay) ** 2 <= r2) continue; // the brush was already here: same pass
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const qx = px - ax - t * dx, qy = py - ay - t * dy;
      if (qx * qx + qy * qy > r2) continue;
      const o = (j * w + i) * 4 + 3;
      // The top coat with goo here goes (the last layer is the top). Faint edge wisps above it go with it.
      for (let k = layers.length - 1; k >= 0; k--) {
        const a = data[k].data[o];
        if (!a) continue;
        data[k].data[o] = 0; dirty[k] = true;
        if (a > 20) break;
      }
    }
    dirty.forEach((d, k) => d && layers[k].getContext('2d')!.putImageData(data[k], x0, y0));
    paint();
  }

  // A touch that moves is a rub; a short one that stays put goes through to the card under it.
  /** How much of this card is clear of every coat, 0 to 1 (sampled on a grid). */
  function clearOf(card: Element) {
    const b = card.getBoundingClientRect(), N = 24, M = 12;
    const px = layers.map(l => l.getContext('2d')!.getImageData(b.left * dpr, b.top * dpr, b.width * dpr, b.height * dpr));
    let clear = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const x = Math.floor(((i + 0.5) / N) * b.width * dpr), y = Math.floor(((j + 0.5) / M) * b.height * dpr);
      if (!px.some(d => d.data[(y * d.width + x) * 4 + 3] > 20)) clear++;
    }
    return clear / (N * M);
  }

  // Every finger is its own touch: where it went down, and whether it has moved. A second finger never borrows the
  // first one's point (that drew a band between them).
  const downs = new Map<number, { x: number; y: number; moved: boolean }>();
  const lift = (id: number) => { downs.delete(id); lastAt.delete(id); };
  canvas.addEventListener('pointerdown', e => {
    downs.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false });
    lastAt.delete(e.pointerId);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine without */ }
  });
  canvas.addEventListener('pointermove', e => {
    const down = downs.get(e.pointerId);
    if (!down || !on) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP) { down.moved = true; rub(down.x, down.y, e.pointerId); }
    if (!down.moved) return;
    const pts = e.getCoalescedEvents?.() ?? [];
    for (const p of pts.length ? pts : [e]) rub(p.clientX, p.clientY, e.pointerId); // every point of a fast swipe
  });
  canvas.addEventListener('pointerup', e => {
    const down = downs.get(e.pointerId);
    lift(e.pointerId);
    // A still tap reaches a card only once it's at least CLEAR wiped (all coats): no blind or peek-hole picks. It
    // arrives as a click at the finger's spot, so Freeze's ice under the goo cracks where you tapped.
    if (down && !down.moved) {
      const x = e.clientX, y = e.clientY;
      const card = cards().find(c => { const b = c.getBoundingClientRect(); return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; });
      if (card) {
        if (clearOf(card) >= CLEAR) card.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
      } else { // not a card: whatever button is under the finger
        canvas.style.pointerEvents = 'none';
        const button = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('button');
        canvas.style.pointerEvents = on ? 'auto' : 'none';
        button?.click();
      }
    }
  });
  canvas.addEventListener('pointercancel', e => lift(e.pointerId));
  addEventListener('resize', () => { if (on) cover(); }); // turning the phone redraws the goo (wiped bits come back)

  return {
    set(n: number) { stacks = Math.max(0, n); },
    cover,
    clear,
    get stacks() { return stacks; },
  };
}
