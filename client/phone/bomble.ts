// Bomble on the phone (DESIGN.md, Bomble): the nukes the player's dog planes dropped fly over the answer screen, one
// per Bomble they have (just the bombs; the planes stay on the TV). They're already on the screen, at random spots,
// when the question shows, and fly in semi-straight lines: some bounce off the edges for a while, some cross from one side to the
// other (or top to bottom, or bottom to top). Touch one and it blows up (`onHit`, the game decides the timeout); it
// flies back in from an edge a moment later. Drawn in 3D with the TV's own nuke, at three-quarters of the screen's resolution
// so it's cheap. The phone is always landscape.
import * as THREE from 'three';
import { nuke } from '../bomber.ts';
import { boom, phoneBomble, phoneBombsDrop, phoneQuestionOver } from '../bomble-sounds.ts';

/** Render scale against CSS pixels: three-quarters, smoothed when it's scaled up. */
export const RES = 0.75;
/** Bombs on screen per Bomble stack: 1 → 4, 2 → 6, 3 → 8, 4 → 9, 5 → 10, then one more per stack. To tune. */
export const BOMBS_PER_STACKS = [0, 4, 6, 8, 9, 10];
export const bombsFor = (stacks: number) =>
  stacks < BOMBS_PER_STACKS.length ? BOMBS_PER_STACKS[stacks] : BOMBS_PER_STACKS.at(-1)! + stacks - (BOMBS_PER_STACKS.length - 1);
const BACK_AFTER = 3; // seconds before a blown-up bomb flies back in

type Mode = 'bounce' | 'cross' | 'wait';
type Flyer = {
  group: THREE.Group; i: number;
  pos: THREE.Vector2; vel: THREE.Vector2; // CSS pixels, y down
  mode: Mode; timer: number; turn: number; turnIn: number; side: number; // side: which way it faces, 1 = right
  seen: boolean; // has come onto the screen this pass (only then can it leave)
  cruise: number; // its own speed: a bump changes its direction, never how fast it goes
};

export type BombleScreen = { set(n: number): void; drop(delay?: number): void; calm(): void; stop(): void; readonly count: number;
  peek(): unknown };

/**
 * `timeout`: seconds a bomb takes you out for (the game's to set; the lab uses 2). While it runs, a dimmed cover with a
 * countdown blocks everything on the phone: answering, rubbing Gloop off, even the other bombs.
 */
export function bombleScreen(opts: { onHit?: () => void; timeout?: number } = {}): BombleScreen {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50';
  document.body.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.setPixelRatio(RES);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a45, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  // Ortho camera in CSS pixels; world y is -screen y.
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
  let W = 1, H = 1, len = 100;
  function resize() {
    W = innerWidth; H = innerHeight;
    renderer.setSize(W, H, false);
    Object.assign(camera, { left: 0, right: W, top: 0, bottom: -H });
    camera.updateProjectionMatrix();
    len = Math.min(W, H) * 0.24; // a bomb is about a quarter of the screen's short side, nose to tail
  }
  resize();
  addEventListener('resize', resize);

  const flyers: Flyer[] = [];
  let wanted = 0, stacks = 0, live = false, raf = 0, last = performance.now();
  const speed = () => len * (1.3 + Math.random() * 0.55); // per second (nudged up 2026-12-13)

  function make(i: number): Flyer {
    const made = nuke(66); // built about 100 long, scaled to `len`
    made.group.rotation.z = Math.PI / 2; // nose-down along y → nose forward along +x
    made.group.position.x = made.height / 2; // centred on its middle
    const group = new THREE.Group();
    group.add(made.group);
    group.userData.long = made.height;
    scene.add(group);
    return { group, i, pos: new THREE.Vector2(), vel: new THREE.Vector2(), mode: 'wait', timer: 0, turn: 0, turnIn: 0, side: 1, seen: false, cruise: 1 };
  }

  /** Already there: at a random spot on screen (kept apart from the others), flying off in a random direction. */
  function spawn(f: Flyer) {
    const m = len * 0.5;
    let best = new THREE.Vector2(), bestGap = -1;
    for (let k = 0; k < 12; k++) { // the spot furthest from the other bombs, of a dozen tries
      const p = new THREE.Vector2(m + Math.random() * (W - 2 * m), m + Math.random() * (H - 2 * m));
      let gap = Infinity;
      for (const o of flyers) if (o !== f && o.group.visible && o.mode !== 'wait') gap = Math.min(gap, p.distanceTo(o.pos));
      if (gap > bestGap) { bestGap = gap; best = p; }
    }
    const a = Math.random() * Math.PI * 2;
    f.pos.copy(best);
    f.cruise = speed();
    f.vel.set(Math.cos(a), Math.sin(a)).multiplyScalar(f.cruise);
    f.mode = 'bounce';
    f.timer = 3 + Math.random() * 4;
    f.seen = true;
    f.group.visible = true;
  }

  /** Back after a while, flying in from an edge (after it was blown up). */
  function later(f: Flyer, after: number) {
    f.mode = 'wait';
    f.group.visible = false;
    setTimeout(() => { if (live && f.mode === 'wait' && f.i < wanted) pass(f); }, after * 1000);
  }

  /** A new pass from just off a random edge: crossing to the opposite one, or bouncing about for a while. */
  function pass(f: Flyer) {
    const edge = Math.floor(Math.random() * 4), m = len * 0.7, v = speed();
    const across = edge < 2; // 0 left, 1 right, 2 top, 3 bottom
    f.pos.set(edge === 0 ? -m : edge === 1 ? W + m : W * (0.15 + Math.random() * 0.7),
      edge === 2 ? -m : edge === 3 ? H + m : H * (0.15 + Math.random() * 0.7));
    // Towards the far edge, at a random spot along it.
    const aim = across
      ? new THREE.Vector2(edge === 0 ? W : -W, H * (0.15 + Math.random() * 0.7) - f.pos.y)
      : new THREE.Vector2(W * (0.15 + Math.random() * 0.7) - f.pos.x, edge === 2 ? H : -H);
    f.vel.copy(aim.normalize().multiplyScalar(v));
    f.cruise = v;
    f.mode = Math.random() < 0.5 ? 'cross' : 'bounce';
    f.timer = f.mode === 'bounce' ? 4 + Math.random() * 5 : 0;
    f.seen = false;
    f.group.visible = true;
  }

  /** `n` is how many Bomble stacks the player has; the bombs on screen go by `bombsFor`. */
  function set(n: number) {
    const had = wanted;
    stacks = n;
    n = wanted = bombsFor(n);
    while (flyers.length < n) flyers.push(make(flyers.length));
    flyers.forEach((f, i) => {
      if (i >= n) { f.mode = 'wait'; f.group.visible = false; }
      else if (live && i >= had) spawn(f); // a new Bomble mid-question: its bombs are just there
    });
    phoneBomble(stacks); // before the question: the hum, and the dogs barking (one dog per stack)
  }

  function drop(delay = 0.6) {
    live = true;
    phoneBomble(stacks);
    phoneBombsDrop(delay); // and the barking stops
    flyers.forEach(f => { f.mode = 'wait'; f.group.visible = false; });
    flyers.slice(0, wanted).forEach(spawn); // already flying about when the question shows
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  /** The player has answered: the bombs have nothing left to guard, so they go. The sounds wait for the question's end. */
  function calm() {
    live = false;
    for (const f of flyers) { f.mode = 'wait'; f.group.visible = false; }
    cancelAnimationFrame(raf);
    raf = 0;
    renderer.clear();
  }

  function stop() {
    calm();
    phoneQuestionOver();
  }

  // Touches: a touch on a bomber blows it up and is swallowed; anything else goes through to the answers. A finger
  // that slides into one (rubbing Gloop off, say) sets it off too.
  const hit = (x: number, y: number) => flyers.slice(0, wanted).find(f => f.group.visible && f.mode !== 'wait' &&
    Math.hypot(x - f.pos.x, y - f.pos.y) <= len * 0.45);
  /** The phone's own buttons (settings, full screen) are out of the bombs' reach. */
  const onUi = (e: Event) => !!(e.target as Element | null)?.closest?.('[data-phone-ui]');
  function touch(e: PointerEvent) {
    if (!live || onUi(e)) return;
    const f = hit(e.clientX, e.clientY);
    if (!f) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    blowUp(f);
    opts.onHit?.();
  }
  const pressed = new Set<number>();
  // Timed out: every touch is swallowed before anything else sees it, a rub already going included.
  const swallow = (e: Event) => { if (performance.now() < outUntil) { e.preventDefault(); e.stopImmediatePropagation(); return true; } return false; };
  addEventListener('pointerdown', e => { pressed.add(e.pointerId); if (!swallow(e)) touch(e); }, { capture: true });
  addEventListener('pointermove', e => {
    if (swallow(e) || !live || !pressed.has(e.pointerId) || onUi(e)) return;
    const f = hit(e.clientX, e.clientY);
    if (!f) return;
    e.stopImmediatePropagation(); // and the rub stops here
    blowUp(f);
    opts.onHit?.();
  }, { capture: true });
  addEventListener('pointerup', swallow, { capture: true });

  // The timeout cover: dims the screen under the bombs, with a countdown.
  let outUntil = 0;
  const cover = document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:45;display:none;place-items:center;background:rgba(25,18,10,.55);' +
    'font:800 28px/1.1 system-ui,sans-serif;color:#fff;text-align:center;text-shadow:0 2px 6px #0008;touch-action:none';
  document.body.append(cover);
  function timeOut() {
    const s = opts.timeout ?? 2;
    outUntil = performance.now() + s * 1000;
    navigator.vibrate?.(250);
    cover.style.display = 'grid';
    const tick = () => {
      const left = (outUntil - performance.now()) / 1000;
      if (left <= 0 || !live) { cover.style.display = 'none'; outUntil = 0; return; }
      cover.innerHTML = `<div>BOOM!<div style="font-size:56px;margin-top:6px">${left.toFixed(1)}</div></div>`;
      requestAnimationFrame(tick);
    };
    tick();
  }
  for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, e => pressed.delete(e.pointerId), { capture: true });
  // A click that follows a swallowed touch must not land on an answer either.
  let swallowedAt = 0;
  addEventListener('click', e => { if (performance.now() - swallowedAt < 400) { e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true });

  function blowUp(f: Flyer) {
    swallowedAt = performance.now();
    timeOut();
    boom();
    const puff = document.createElement('div');
    const size = len * 1.4;
    puff.style.cssText = `position:fixed;left:${f.pos.x - size / 2}px;top:${f.pos.y - size / 2}px;width:${size}px;height:${size}px;
      border-radius:50%;pointer-events:none;z-index:51;background:radial-gradient(circle,#fff 0 30%,#ffd23f 45%,#e8553d 62%,transparent 70%);
      transform:scale(.2);opacity:1;transition:transform .35s ease-out,opacity .5s ease-in .15s`;
    document.body.append(puff);
    requestAnimationFrame(() => { puff.style.transform = 'scale(1)'; puff.style.opacity = '0'; });
    setTimeout(() => puff.remove(), 800);
    later(f, BACK_AFTER);
  }

  const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
  const _roll = new THREE.Quaternion();
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    const mine = flyers.slice(0, wanted);
    bump(mine.filter(f => f.mode !== 'wait' && f.group.visible));
    for (const f of mine) step(f, dt, t);
    renderer.render(scene, camera);
  }

  /** Bombs that meet bounce off each other, like billiard balls: they swap the part of their speed that points at
   *  each other, and keep the rest. Counted as round, about the bomb's fat middle. */
  const _n = new THREE.Vector2();
  function bump(on: Flyer[]) {
    const r = len * 0.25; // each bomb's radius
    for (let a = 0; a < on.length; a++) for (let b = a + 1; b < on.length; b++) {
      const A = on[a], B = on[b];
      _n.subVectors(B.pos, A.pos);
      const d = _n.length();
      if (d >= 2 * r || d < 1e-3) continue;
      _n.divideScalar(d);
      const closing = A.vel.dot(_n) - B.vel.dot(_n);
      if (closing <= 0) continue; // already moving apart
      A.vel.addScaledVector(_n, -closing);
      B.vel.addScaledVector(_n, closing);
      // Back to their own speeds, in the new directions (a head-on bump could otherwise leave one nearly still).
      for (const [F, away] of [[A, -1], [B, 1]] as const) {
        if (F.vel.lengthSq() < 1e-4) F.vel.copy(_n).multiplyScalar(away);
        F.vel.setLength(F.cruise);
      }
    }
  }

  function step(f: Flyer, dt: number, t: number) {
    if (f.mode === 'wait') return;
    {
      // Semi-straight: the heading drifts a little, re-picked every second or two.
      if ((f.turnIn -= dt) <= 0) { f.turn = (Math.random() - 0.5) * 0.7; f.turnIn = 1 + Math.random() * 1.5; }
      f.vel.rotateAround(new THREE.Vector2(), f.turn * dt);
      const m = len * 0.4;
      if (f.mode === 'bounce') {
        f.timer -= dt; // how much longer it bounces
        if (f.timer > 0) { // bounce off the edges
          if ((f.pos.x < m && f.vel.x < 0) || (f.pos.x > W - m && f.vel.x > 0)) f.vel.x *= -1;
          if ((f.pos.y < m && f.vel.y < 0) || (f.pos.y > H - m && f.vel.y > 0)) f.vel.y *= -1;
        }
      }
      const off = len * 0.8;
      if (f.pos.x > 0 && f.pos.x < W && f.pos.y > 0 && f.pos.y < H) f.seen = true;
      if (f.seen && (f.mode === 'cross' || f.timer <= 0) &&
        (f.pos.x < -off || f.pos.x > W + off || f.pos.y < -off || f.pos.y > H + off)) {
        f.mode = 'wait';
        f.group.visible = false;
        setTimeout(() => { if (live && f.mode === 'wait' && f.i < wanted) pass(f); }, 300 + Math.random() * 900);
        return;
      }
    }
    f.pos.addScaledVector(f.vel, dt);

    // Pose: nose along its way, kept upright (it faces left or right, and only swaps when it's clearly going the
    // other way), slowly turning round its own length as it goes.
    const s = f.vel.length() || 1, dx = f.vel.x / s, dy = -f.vel.y / s; // world: y up
    if (Math.abs(dx) > 0.25) f.side = Math.sign(dx);
    _x.set(dx, dy, 0);
    _y.set(-dy * f.side, dx * f.side, 0); // up, on its side
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z);
    f.group.quaternion.setFromRotationMatrix(_m);
    _roll.setFromAxisAngle(new THREE.Vector3(1, 0, 0), t * 1.5 + f.i);
    f.group.quaternion.multiply(_roll);
    f.group.position.set(f.pos.x, -f.pos.y, 0);
    f.group.scale.setScalar(len / f.group.userData.long);
  }

  // peek: each bomber's state, for checks.
  const peek = () => flyers.map(f => ({ mode: f.mode, pos: f.pos.toArray().map(Math.round), vel: f.vel.toArray().map(Math.round), side: f.side, q: f.group.quaternion.toArray().map(v => +v.toFixed(2)) }));
  return { set, drop, calm, stop, peek, get count() { return stacks; } };
}
