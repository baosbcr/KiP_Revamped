// Nibblers on the TV (DESIGN.md, Nibblers): little rats at the player's feet. Built in code (our own, no licence) and
// rigid: no bones, only the whole rat moving (hops, darts, tips), which is the derpy point. Four behaviours to pick
// from (João, 2026-12-16), tried side by side at /rats.html (dev only).
import * as THREE from 'three';

export type RatStyle = 'hop' | 'scurry' | 'derp' | 'conga' | 'derpconga';
export const RAT_STYLES: { style: RatStyle; name: string; blurb: string }[] = [
  { style: 'hop', name: 'A · Hopper', blurb: 'little hops to a new spot, then a quick nibbling bob' },
  { style: 'scurry', name: 'B · Mouse', blurb: 'fast darts, freezes dead still, twitchy turns, ducks behind the legs' },
  { style: 'derp', name: 'C · Derp', blurb: 'slow wobbly waddle, sits up and stares, sometimes tips over' },
  { style: 'conga', name: 'D · Conga', blurb: 'a little train hopping round the feet, now and then it reverses and bumps' },
  { style: 'derpconga', name: 'E · Derpy conga', blurb: 'C + D: a slow wobbly train round the feet; at each stop every rat does its own derpy thing (stare, lazy chew, nothing), and bumps tip them over' },
];

/** Rats at the feet, by stacks (my suggestion: 2, then 1 more per stack). */
export const tvRatsFor = (stacks: number) => (stacks <= 0 ? 0 : 1 + stacks);

const FUR = new THREE.MeshStandardMaterial({ color: 0x8c8178, roughness: 0.95, flatShading: true });
const PINK = new THREE.MeshStandardMaterial({ color: 0xe9a3ab, roughness: 0.8, flatShading: true });
const EYE = new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.3 });

/** A low-poly rat, `len` long, facing +z, sitting on y = 0. */
export function ratMesh(len: number) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), FUR);
  body.scale.set(len * 0.5, len * 0.42, len * 0.75);
  body.position.set(0, len * 0.21, -len * 0.05);
  const head = new THREE.Mesh(new THREE.ConeGeometry(len * 0.17, len * 0.38, 7), FUR);
  head.rotation.x = Math.PI / 2;
  head.position.set(0, len * 0.24, len * 0.42);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(len * 0.045, 6, 4), PINK);
  nose.position.set(0, len * 0.24, len * 0.61);
  g.add(body, head, nose);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(len * 0.1, 6, 4), PINK);
    ear.scale.set(1, 1, 0.35);
    ear.position.set(s * len * 0.12, len * 0.38, len * 0.3);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(len * 0.035, 6, 4), EYE);
    eye.position.set(s * len * 0.09, len * 0.3, len * 0.45);
    g.add(ear, eye);
    for (const z of [0.18, -0.25]) {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(len * 0.05, 5, 3), PINK);
      foot.position.set(s * len * 0.15, len * 0.02, z * len);
      g.add(foot);
    }
  }
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, len * 0.15, -len * 0.4), new THREE.Vector3(len * 0.1, len * 0.06, -len * 0.7),
    new THREE.Vector3(-len * 0.05, len * 0.04, -len * 1.0), new THREE.Vector3(len * 0.12, len * 0.1, -len * 1.2),
  ]), 12, len * 0.025, 4), PINK);
  g.add(tail);
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return g;
}

interface Rat {
  mesh: THREE.Group;
  pos: THREE.Vector2; // world x, z
  from: THREE.Vector2;
  to: THREE.Vector2;
  yaw: number;
  wantYaw: number;
  state: string;
  t: number; // time in this state
  dur: number;
  k: number; // which rat
  act?: 'chew' | 'sit' | 'stare' | 'ignore'; // the derpy conga: what it does at this (group) stop
  own?: { act: 'chew' | 'sit' | 'stare' | 'ignore'; left: number; look: number }; // its own stop, outside the herd
  spin?: number; // its own way round the feet (rad/s), outside the herd
  interest?: number; // 0..1, how keen on the player it is right now
  actFor?: number; // which stop that was picked for
  tip?: number; // the derpy conga: time since it tipped over (undefined: upright)
  slot?: number; // the derpy conga: its random place round the circle (radians), re-rolled now and then
  seed: number; // its own quirks: how far off the line it runs, and how it drifts
  stray?: { hops: number; t: number; from: THREE.Vector2; to: THREE.Vector2; nibble: number }; // off on its own
  jump?: number; // a startled hop in place: time into it
}

const _v = new THREE.Vector2();
const _w = new THREE.Vector2(); // a train spot (kept apart from _v, which far() and face() overwrite)
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const angleTo = (from: THREE.Vector2, to: THREE.Vector2) => Math.atan2(to.x - from.x, to.y - from.y);
const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * Math.min(1, k);

/** The rats round one player. `h` is the player's height; `owner` is where they stand (it can walk). */
export class Nibblers {
  rats: Rat[] = [];
  private len: number;
  private conga = { angle: Math.random() * 6, dir: 1, bump: 0, gnaw: 0, nextGnaw: 3, stop: 0, herd: 0, nextHerd: rand(4, 8) };

  constructor(private scene: THREE.Object3D, private owner: THREE.Object3D, private h: number, public style: RatStyle) {
    this.len = h * 0.24;
  }

  /** How close to the owner's middle a rat may get (the avatar widens it round Freeze's ice). */
  minR = 0;
  private leaving = 0; // > 0: they're scattering (time since)

  /** How many rats there are (not counting ones running off). */
  get count() { return this.leaving ? 0 : this.rats.length; }

  set(count: number) {
    if (this.leaving && count > 0) { this.set0(); }
    while (this.rats.length < count) {
      const mesh = ratMesh(this.len);
      const k = this.rats.length;
      const a = Math.random() * Math.PI * 2, r = this.h * rand(0.3, 0.55);
      const pos = new THREE.Vector2(this.owner.position.x + Math.cos(a) * r, this.owner.position.z + Math.sin(a) * r);
      this.scene.add(mesh);
      this.rats.push({ mesh, pos, from: pos.clone(), to: pos.clone(), yaw: Math.random() * 6, wantYaw: 0, state: 'idle', t: 0, dur: rand(0.1, 0.8), k, seed: Math.random() * 100 });
    }
    while (this.rats.length > count) this.rats.pop()!.mesh.removeFromParent();
  }
  private set0() { this.leaving = 0; while (this.rats.length) this.rats.pop()!.mesh.removeFromParent(); }

  /**
   * Time's up: they're off at once, every which way (DESIGN.md: "leave immediately... instantaneous and chaotic"),
   * in big frantic hops, and gone in well under a second.
   */
  scatter() {
    if (!this.rats.length || this.leaving) return;
    this.leaving = 1e-6;
    const c = _v.set(this.owner.position.x, this.owner.position.z);
    for (const r of this.rats) {
      const away = r.pos.clone().sub(c);
      if (away.lengthSq() < 1e-6) away.set(Math.random() - 0.5, Math.random() - 0.5);
      away.normalize().rotateAround(new THREE.Vector2(), rand(-0.6, 0.6));
      r.to.copy(away.multiplyScalar(this.h * rand(3.5, 5)));
      r.wantYaw = r.yaw = Math.atan2(r.to.x, r.to.y);
      r.dur = rand(0, 0.12); // a twitch before it bolts
    }
  }
  private updateLeaving(dt: number) {
    const T = 0.75;
    this.leaving += dt;
    for (const r of this.rats) {
      const u = Math.max(0, this.leaving - r.dur);
      r.pos.addScaledVector(r.to, (u > 0 ? dt : 0) / T);
      const hop = (u * 6 + r.k * 0.3) % 1;
      r.mesh.position.set(r.pos.x, u > 0 ? 4 * hop * (1 - hop) * this.h * 0.12 : 0, r.pos.y);
      r.mesh.rotation.set(-0.3, r.yaw, Math.sin(u * 40 + r.k) * 0.3, 'YXZ');
      r.mesh.scale.setScalar(Math.max(0, 1 - Math.max(0, u - T * 0.6) / (T * 0.4)));
    }
    if (this.leaving > T + 0.15) this.set0();
  }

  /**
   * A spot right by the owner's feet (they're after the player: João, 2026-12-16), in front and to the sides mostly,
   * so the TV sees them. `behind` for hiding.
   */
  private spot(behind = false) {
    const a = behind ? rand(Math.PI * 0.75, Math.PI * 1.25) : rand(-Math.PI * 0.6, Math.PI * 0.6);
    const r = this.h * (behind ? rand(0.18, 0.26) : rand(0.2, 0.36));
    return new THREE.Vector2(this.owner.position.x + Math.sin(a) * r, this.owner.position.z + Math.cos(a) * r);
  }

  /** The trains go round a point a little in front of the feet, so the TV sees most of the loop. */
  private ahead() { return this.owner.position.z + this.h * 0.16; }

  /** Turns to look at the owner's feet. */
  private face(r: Rat) { r.wantYaw = angleTo(r.pos, _v.set(this.owner.position.x, this.owner.position.z)); }
  /** A bite at the shoe: a little lunge towards the player, `u` 0..1 through it. */
  private lunge(r: Rat, u: number) {
    const k = Math.sin(u * Math.PI) * this.h * 0.04;
    return { dx: Math.sin(r.yaw) * k, dz: Math.cos(r.yaw) * k };
  }

  /** Far from the owner (they walked off): every style just has to catch up. */
  private far(r: Rat) { return r.pos.distanceTo(_v.set(this.owner.position.x, this.owner.position.z)) > this.h * 0.95; }

  update(dt: number) {
    if (this.leaving) return this.updateLeaving(dt);
    if (this.style === 'conga') this.updateConga(dt);
    if (this.style === 'derpconga') { this.updateDerpConga(dt); this.keepApart(); }
    for (const r of this.rats) {
      r.t += dt;
      let y = 0, pitch = 0, roll = 0;
      if (this.style === 'hop') ({ y, pitch } = this.hop(r));
      else if (this.style === 'scurry') ({ y } = this.scurry(r, dt));
      else if (this.style === 'derp') ({ y, pitch, roll } = this.derp(r, dt));
      else if (this.style === 'conga') ({ y } = this.congaRat(r));
      else ({ y, pitch, roll } = this.derpCongaRat(r, dt));
      r.yaw = r.state === 'snap' ? r.wantYaw : turn(r.yaw, r.wantYaw, dt * 14);
      this.keepOut(r);
      const bite = r.state === 'nibble' || r.state === 'gnaw' ? this.lunge(r, (r.t * 3.5) % 1) : { dx: 0, dz: 0 };
      r.mesh.position.set(r.pos.x + bite.dx, y, r.pos.y + bite.dz);
      r.mesh.rotation.set(pitch, r.yaw, roll, 'YXZ');
    }

  }

  // A · Hopper: hop, hop, hop to a spot, look about, then a quick nibbling bob.
  private hop(r: Rat) {
    const h = this.h;
    if (r.state === 'hop') {
      const u = Math.min(1, r.t / r.dur);
      r.pos.lerpVectors(r.from, r.to, u);
      if (u >= 1) {
        const far = this.far(r);
        if (far || r.to.distanceTo(r.pos) > 0.01 || Math.random() < 0.55) return this.nextHop(r, far), { y: 0, pitch: 0 };
        this.face(r);
        r.state = Math.random() < 0.75 ? 'nibble' : 'idle'; r.t = 0; r.dur = r.state === 'nibble' ? rand(0.8, 1.6) : rand(0.3, 0.9);
      }
      return { y: 4 * u * (1 - u) * h * 0.09, pitch: (0.5 - u) * 0.5 };
    }
    if (r.state === 'nibble') {
      const bob = Math.max(0, Math.sin(r.t * 22));
      if (r.t > r.dur) { r.state = 'idle'; r.t = 0; r.dur = rand(0.2, 0.6); }
      return { y: 0, pitch: bob * 0.35 };
    }
    if (r.t > r.dur || this.far(r)) this.nextHop(r, this.far(r));
    return { y: 0, pitch: 0 };
  }
  private nextHop(r: Rat, far: boolean) {
    const goal = far ? this.spot() : r.state === 'hop' && Math.random() < 0.6 ? r.to.clone().add(_v.set(rand(-1, 1), rand(-1, 1)).multiplyScalar(this.h * 0.12)) : this.spot();
    const step = goal.clone().sub(r.pos);
    const max = this.h * (far ? 0.35 : 0.18);
    if (step.length() > max) step.setLength(max);
    r.from.copy(r.pos); r.to.copy(r.pos).add(step);
    r.wantYaw = angleTo(r.from, r.to);
    r.state = 'hop'; r.t = 0; r.dur = far ? 0.22 : 0.28;
  }

  // B · Mouse: dart, freeze, twitch, dart; sometimes duck behind the legs for a bit.
  private scurry(r: Rat, dt: number) {
    if (r.state === 'dart') {
      const left = r.to.clone().sub(r.pos), speed = this.h * 2.4 * dt;
      if (left.length() <= speed) {
        r.pos.copy(r.to); r.t = 0;
        // Stops dead, staring at the player; half the time it creeps in for a nibble at the shoe.
        this.face(r); r.state = 'snap';
        r.dur = rand(0.4, 1.4);
        if (Math.random() < 0.5) r.state = 'gnaw';
      }
      else r.pos.add(left.setLength(speed));
      return { y: Math.abs(Math.sin(r.t * 60)) * this.h * 0.01 }; // skittering feet
    }
    if (r.state === 'gnaw') {
      if (r.t > r.dur) { r.state = 'freeze'; r.t = 0; r.dur = rand(0.3, 1); }
      return { y: 0 };
    }
    if (r.state === 'freeze' || r.state === 'snap') {
      // Dead still, staring at the player, with a twitchy glance away now and then (and straight back).
      if (r.state === 'snap') r.state = 'freeze';
      if (Math.random() < dt * 2.5) {
        if (Math.abs(Math.atan2(Math.sin(r.wantYaw - r.yaw), Math.cos(r.wantYaw - r.yaw))) < 0.1 && Math.random() < 0.5) r.wantYaw = r.yaw + rand(-0.6, 0.6);
        else this.face(r);
        r.state = 'snap';
      }
      if (r.t > r.dur || this.far(r)) {
        r.to = this.far(r) ? this.spot() : this.spot(Math.random() < 0.2);
        r.wantYaw = angleTo(r.pos, r.to); r.state = 'dart'; r.t = 0;
      }
      return { y: 0 };
    }
    r.state = 'freeze'; r.t = 0; r.dur = rand(0.2, 1);
    return { y: 0 };
  }

  // C · Derp: a slow wobbly waddle, sits up and stares, and every so often tips over onto its side.
  private derp(r: Rat, dt: number) {
    const h = this.h;
    if (r.state === 'waddle') {
      const left = r.to.clone().sub(r.pos), speed = h * (this.far(r) ? 0.9 : 0.25) * dt;
      if (left.length() <= speed) {
        r.pos.copy(r.to); r.t = 0;
        const roll = Math.random();
        r.state = roll < 0.4 ? 'sit' : roll < 0.55 ? 'tip' : roll < 0.8 ? 'nibble' : 'stare'; r.dur = r.state === 'tip' ? 1.6 : rand(1.2, 3);
        if (r.state !== 'tip') this.face(r); // sits up and stares at the player, or has a go at the shoe
      } else r.pos.add(left.setLength(speed));
      return { y: Math.abs(Math.sin(r.t * 9)) * h * 0.015, pitch: 0, roll: Math.sin(r.t * 9) * 0.22 };
    }
    const done = r.t > r.dur || this.far(r);
    if (done) {
      r.to = this.spot(); r.wantYaw = angleTo(r.pos, r.to); r.state = 'waddle'; r.t = 0;
      return { y: 0, pitch: 0, roll: 0 };
    }
    if (r.state === 'sit') return { y: 0, pitch: -Math.min(1, r.t * 4) * 0.7, roll: 0 }; // sits up on its bum
    if (r.state === 'tip') {
      // Over it goes, lies there a moment, then pops back up.
      const over = r.t < 0.25 ? r.t / 0.25 : r.t < 1.3 ? 1 : 1 - (r.t - 1.3) / 0.3;
      return { y: 0, pitch: 0, roll: Math.max(0, over) * 1.5 * (r.k % 2 ? 1 : -1) };
    }
    if (r.state === 'nibble') return { y: 0, pitch: Math.max(0, Math.sin(r.t * 14)) * 0.3, roll: 0 }; // a slow, lazy chew
    return { y: 0, pitch: 0, roll: 0 }; // stare: just sits there
  }

  // D · Conga: one train round the feet, hopping in step; now and then it reverses and they bump into each other.
  private updateConga(dt: number) {
    const c = this.conga;
    c.bump = Math.max(0, c.bump - dt);
    c.gnaw = Math.max(0, c.gnaw - dt);
    // Every few seconds the train stops, they all turn in and have a go at the feet.
    if ((c.nextGnaw -= dt) <= 0) { c.gnaw = 1.4; c.nextGnaw = rand(2.5, 5); }
    if (c.bump <= 0 && c.gnaw <= 0) c.angle += dt * 1.1 * c.dir;
    if (Math.random() < dt * 0.12 && c.bump <= 0 && c.gnaw <= 0) { c.dir *= -1; c.bump = 0.6; }
  }
  private congaRat(r: Rat) {
    const c = this.conga, R = this.h * (c.gnaw > 0 ? 0.24 : 0.34), gap = 0.6;
    if (c.gnaw > 0 && !this.far(r)) {
      r.state = 'gnaw';
      const a = c.angle - r.k * gap * c.dir;
      r.pos.lerp(_v.set(this.owner.position.x + Math.sin(a) * R, this.ahead() + Math.cos(a) * R), 0.2);
      this.face(r);
      return { y: 0 };
    }
    r.state = 'train';
    const a = c.angle - r.k * gap * c.dir;
    const want = _w.set(this.owner.position.x + Math.sin(a) * R, this.ahead() + Math.cos(a) * R);
    // During a bump they stop dead and the back ones bunch up.
    if (c.bump > 0) want.lerp(r.pos, 0.85);
    const before = r.pos.clone();
    r.pos.lerp(want, this.far(r) ? 0.15 : 0.35);
    if (before.distanceToSquared(r.pos) > 1e-6) r.wantYaw = angleTo(before, r.pos);
    const hopT = (r.t * 3.2 + r.k * 0.35) % 1;
    return { y: c.bump > 0 ? 0 : 4 * hopT * (1 - hopT) * this.h * 0.06 };
  }

  // E · Derpy conga (João, 2026-12-16: "mix conga and derp"): the train goes round slowly, waddling instead of
  // hopping. It stops every few seconds, and each rat does its own thing at the feet: sits up and stares at the
  // player, has a lazy chew at the shoe, or just sits there. When the train reverses, the bumped rat tips over and
  // lies there a moment; now and then one tips over on its own and the ones behind pile up.
  // Mostly they're each their own rat (João, 2026-12-16): own pace and way round, own stops, and own interest in the
  // player, keen ones chewing and staring, bored ones further out looking elsewhere. Every 8-14 s they fall into the
  // herd for 5-9 s: the train, the reversals and bumps, and the group stops where they all turn in.
  // With some of the Hopper's disorder (João, 2026-12-16: "a tad overly organised"): each rat runs off the line by its
  // own amount and drifts, now and then does a startled hop in place, and every so often one breaks away for a few
  // hops and a nibble of its own before waddling back into the train.
  private updateDerpConga(dt: number) {
    const c = this.conga;
    // Mostly every rat for itself; every 8-14 s they fall into one herd for a while (the train, the group stops).
    if (c.herd > 0) { c.herd -= dt; if (c.herd <= 0) c.nextHerd = rand(8, 14); }
    else if ((c.nextHerd -= dt) <= 0) { c.herd = rand(5, 9); c.nextGnaw = rand(1, 2.5); }
    const herd = c.herd > 0;
    c.bump = Math.max(0, c.bump - dt);
    c.gnaw = Math.max(0, c.gnaw - dt);
    if (herd && (c.nextGnaw -= dt) <= 0) { c.gnaw = rand(1.6, 2.8); c.nextGnaw = c.gnaw + rand(2, 4); c.stop++; }
    const moving = herd && c.bump <= 0 && c.gnaw <= 0;
    if (moving) c.angle += dt * 0.55 * c.dir;
    const tipOne = (r: Rat | undefined) => { if (r && r.tip === undefined) { r.tip = 0; if (herd) c.bump = Math.max(c.bump, 1.5); } };
    if (moving && Math.random() < dt * 0.15) {
      c.dir *= -1; c.bump = 0.8;
      tipOne(this.rats[Math.random() < 0.5 ? 0 : 1]); // the front of the new direction gets bumped
    }
    if (Math.random() < dt * 0.04) tipOne(this.rats[Math.floor(Math.random() * this.rats.length)]);
  }
  private derpCongaRat(r: Rat, dt: number) {
    // A random place round the feet each (João, 2026-12-16: "not even spread but random spread"); keepApart() stops
    // them landing on each other.
    const c = this.conga, h = this.h, herd = c.herd > 0;
    if (r.slot === undefined) { r.slot = Math.random() * Math.PI * 2; r.spin = rand(0.2, 0.7) * (Math.random() < 0.5 ? -1 : 1); r.interest = Math.random(); }
    // Each rat's own interest in the player drifts (João: "diversify their attention... more individual").
    if (Math.random() < dt * 0.12) r.interest = Math.random();
    const keen = r.interest!;
    // Tipped over: over it goes, lies there, pops back up.
    if (r.tip !== undefined) {
      r.tip += dt;
      const over = r.tip < 0.25 ? r.tip / 0.25 : r.tip < 1.2 ? 1 : 1 - (r.tip - 1.2) / 0.3;
      if (r.tip > 1.5) r.tip = undefined;
      r.state = 'tip';
      return { y: 0, pitch: 0, roll: Math.max(0, over) * 1.5 * (r.k % 2 ? 1 : -1) };
    }
    // Off on its own: a few hops round the feet, a nibble, then back.
    if (r.stray) return this.strayRat(r, dt);
    if (r.jump !== undefined) {
      r.jump += dt;
      const u = r.jump / 0.3;
      if (u >= 1) r.jump = undefined;
      else return { y: 4 * u * (1 - u) * h * 0.1, pitch: (0.5 - u) * 0.6, roll: 0 };
    }
    const groupStop = herd && c.gnaw > 0;
    // Its own stops, outside the herd: what it does depends on how keen it is right now.
    if (!herd && !r.own && Math.random() < dt * 0.35) {
      const acts = keen > 0.65 ? ['chew', 'chew', 'stare', 'sit'] : keen > 0.3 ? ['sit', 'stare', 'ignore'] : ['ignore', 'ignore', 'sit'];
      r.own = { act: acts[Math.floor(Math.random() * acts.length)] as 'chew' | 'sit' | 'stare' | 'ignore', left: rand(1, 3), look: Math.random() * Math.PI * 2 };
      r.t = 0;
    }
    if (herd) r.own = undefined;
    if (r.own && (r.own.left -= dt) <= 0) { r.own = undefined; r.spin = rand(0.2, 0.7) * (Math.random() < 0.5 ? -1 : 1); }
    if (!herd && !r.own) r.slot += r.spin! * dt; // its own way round, at its own pace
    // Where it wants to be: keen rats close in, bored ones hang about further out.
    const t = performance.now() / 1000 + r.seed;
    const close = groupStop || r.own?.act === 'chew';
    const R = h * ((close ? 0.26 : 0.32) + (herd || close ? 0 : (1 - keen) * 0.14) + 0.04 * Math.sin(t * 1.3));
    const a = c.angle + r.slot + 0.2 * Math.sin(t * 0.9);
    const want = _w.set(this.owner.position.x + Math.sin(a) * R, this.ahead() + Math.cos(a) * R);
    if (!this.far(r) && c.bump <= 0 && !groupStop) {
      if (Math.random() < dt * (herd ? 0.05 : 0.1)) { this.goStray(r); return { y: 0, pitch: 0, roll: 0 }; }
      if (Math.random() < dt * 0.2) r.jump = 0;
    }
    const act = groupStop ? (r.actFor !== c.stop ? (r.actFor = c.stop, r.t = 0, r.act = (['chew', 'sit', 'stare'] as const)[Math.floor(Math.random() * 3)]) : r.act) : r.own?.act;
    if (act && !this.far(r)) {
      r.pos.lerp(want, Math.min(1, dt * 3));
      if (act === 'ignore') {
        // Not interested: looks off somewhere else, with the odd glance at the player.
        r.wantYaw = Math.sin(r.t * 0.7 + r.seed) > 0.85 ? angleTo(r.pos, _v.set(this.owner.position.x, this.owner.position.z)) : r.own!.look;
        r.state = 'ignore';
        return { y: 0, pitch: 0, roll: 0 };
      }
      this.face(r);
      r.state = act === 'chew' ? 'gnaw' : act;
      if (act === 'sit') return { y: 0, pitch: -Math.min(1, r.t * 4) * 0.7, roll: 0 };
      if (act === 'chew') return { y: 0, pitch: Math.max(0, Math.sin(r.t * 14)) * 0.3, roll: 0 };
      return { y: 0, pitch: 0, roll: 0 };
    }
    if (herd && c.bump > 0) want.lerp(r.pos, 0.85); // bunching up behind a tipped one
    const before = r.pos.clone();
    r.pos.lerp(want, Math.min(1, dt * (this.far(r) ? 4 : herd ? 6 : 3)));
    const moved = before.distanceTo(r.pos);
    if (moved > 1e-4) r.wantYaw = angleTo(before, r.pos);
    r.state = herd ? 'train' : 'wander';
    // The waddle: side to side, a little bob, only while it's actually going somewhere.
    const w = Math.min(1, moved / (dt * h * 0.1 + 1e-6));
    return { y: Math.abs(Math.sin(r.t * 9 + r.k)) * h * 0.015 * w, pitch: 0, roll: Math.sin(r.t * 9 + r.k) * 0.22 * w };
  }

  /** Outside `minR` of the owner (round the ice column when they're frozen). */
  private keepOut(r: Rat) {
    const ox = this.owner.position.x, oz = this.owner.position.z, min = this.minR + this.len * 0.45;
    const dx = r.pos.x - ox, dz = r.pos.y - oz, d = Math.hypot(dx, dz);
    if (d >= min) return;
    if (d < 1e-4) r.pos.x = ox + min;
    else r.pos.set(ox + (dx / d) * min, oz + (dz / d) * min);
  }

  /** Never on top of each other: any two rats closer than a body length get pushed apart. */
  private keepApart() {
    const min = this.len * 1.1, d = new THREE.Vector2();
    for (let i = 0; i < this.rats.length; i++) for (let j = i + 1; j < this.rats.length; j++) {
      const a = this.rats[i].pos, b = this.rats[j].pos;
      d.subVectors(b, a);
      const len = d.length();
      if (len >= min) continue;
      if (len < 1e-4) d.set(Math.random() - 0.5, Math.random() - 0.5);
      d.setLength((min - len) / 2);
      a.sub(d); b.add(d);
    }
  }

  private goStray(r: Rat) {
    r.stray = { hops: 2 + Math.floor(Math.random() * 3), t: 0, from: r.pos.clone(), to: r.pos.clone(), nibble: 0 };
    this.nextStrayHop(r);
  }
  private nextStrayHop(r: Rat) {
    const s = r.stray!;
    const goal = this.spot(), step = goal.sub(r.pos);
    if (step.length() > this.h * 0.2) step.setLength(this.h * 0.2);
    s.from.copy(r.pos); s.to.copy(r.pos).add(step); s.t = 0;
    r.wantYaw = angleTo(s.from, s.to);
  }
  private strayRat(r: Rat, dt: number) {
    const s = r.stray!;
    s.t += dt;
    if (s.nibble > 0) { // the nibble at the end, at the shoe
      s.nibble -= dt;
      this.face(r);
      r.state = 'gnaw';
      if (s.nibble <= 0) r.stray = undefined; // back to the train (it waddles over)
      return { y: 0, pitch: Math.max(0, Math.sin(s.t * 20)) * 0.35, roll: 0 };
    }
    r.state = 'hop';
    const u = Math.min(1, s.t / 0.27);
    r.pos.lerpVectors(s.from, s.to, u);
    if (u >= 1) {
      if (--s.hops > 0) this.nextStrayHop(r);
      else { s.nibble = rand(0.6, 1.2); s.t = 0; }
    }
    return { y: 4 * u * (1 - u) * this.h * 0.09, pitch: (0.5 - u) * 0.5, roll: 0 };
  }

  dispose() { this.set(0); }
}
