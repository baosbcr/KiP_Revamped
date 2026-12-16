// The four answer arenas: framed panels on the floor in a 2×2 grid, like KiP (and like the phone's buttons: ▲ ◆ at
// the back, ● ■ in front), in front of the landing strip where players wait. Players walk into the one they picked
// when time is up, and the right one lights up. Each answer is printed in the middle of its tray's floor, like KiP: no
// floating labels. Players stand round the print, never on it or in front of it.
import * as THREE from 'three';
import { ARENAS } from '../../shared/protocol.ts';

// Way larger than first built (João, 2026-12-16: 1.6× wasn't enough): the players are small on big trays, like KiP.
export const ARENA_W = 7.6;
export const ARENA_D = 6.0;
const PITCH_X = ARENA_W + 0.7;
const PITCH_Z = ARENA_D + 1.0;
/** The middle of the grid. It sits in front of (closer to the camera than) the landing strip. */
export const ARENA_Z = 1.4;
/** The landing strip, just behind the grid, where players wait. */
/**
 * Well behind the grid (João, 2026-12-16): the answering shot shows plenty of floor in front of the players, like the
 * toss's, and the trays still stay below it.
 */
export const WAIT_Z = ARENA_Z - PITCH_Z / 2 - ARENA_D / 2 - 12;
/** The back edge of the grid. */
export const GRID_BACK = ARENA_Z - PITCH_Z / 2 - ARENA_D / 2;
/** How wide the whole stage is (the grid), for the camera to frame. */
export const STAGE_WIDTH = PITCH_X + ARENA_W + 0.6;
export const STAGE_FRONT = ARENA_Z + PITCH_Z / 2 + ARENA_D / 2;

const arenaX = (i: number) => ((i % 2) - 0.5) * PITCH_X;
const arenaZ = (i: number) => ARENA_Z + (Math.floor(i / 2) - 0.5) * PITCH_Z;
const GREY = new THREE.Color(0x9a958c);

interface Arena {
  group: THREE.Group;
  floor: THREE.MeshStandardMaterial;
  rails: THREE.MeshStandardMaterial;
  base: THREE.Color;
  /** The answer printed on the floor. */
  print: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; mat: THREE.MeshStandardMaterial };
}

/**
 * The answer printed in the middle of each tray (João, 2026-12-16): the text, with the shape under it, centred at the
 * bottom in a rounded box.
 */
const PRINT_W = ARENA_W * 0.6;
const PRINT_D = ARENA_D * 0.42;
const PRINT_Z = 0;
const PRINT_PX = 160; // canvas pixels per metre

export class ArenaStage {
  readonly group = new THREE.Group();
  /** The question whose blank prints are on (main.ts blanks them once per question). */
  printed = -1;
  private arenas: Arena[] = [];
  private spot = new THREE.SpotLight(0xfff2c0, 0, 14, Math.PI / 7, 0.5, 1);
  private lit: number | null = null;
  private litAt = 0;

  constructor(scene: THREE.Scene) {
    ARENAS.forEach((a, i) => {
      const group = new THREE.Group();
      group.position.set(arenaX(i), 0, arenaZ(i));
      const base = new THREE.Color(a.color);
      const floor = new THREE.MeshStandardMaterial({ color: base.clone().lerp(new THREE.Color(0xffffff), 0.55), roughness: 0.9 });
      const rails = new THREE.MeshStandardMaterial({ color: base, roughness: 0.6 });
      const pad = new THREE.Mesh(new THREE.BoxGeometry(ARENA_W, 0.05, ARENA_D), floor);
      pad.position.y = 0.025;
      pad.receiveShadow = true;
      group.add(pad);
      // A raised frame around the panel, like the boxed arenas in KiP.
      const T = 0.14, H = 0.16;
      for (const [w, d, x, z] of [
        [ARENA_W + T, T, 0, ARENA_D / 2], [ARENA_W + T, T, 0, -ARENA_D / 2],
        [T, ARENA_D, ARENA_W / 2, 0], [T, ARENA_D, -ARENA_W / 2, 0],
      ]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), rails);
        rail.position.set(x, H / 2, z);
        rail.castShadow = rail.receiveShadow = true;
        group.add(rail);
      }
      const canvas = document.createElement('canvas');
      Object.assign(canvas, { width: Math.round(PRINT_W * PRINT_PX), height: Math.round(PRINT_D * PRINT_PX) });
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, depthWrite: false });
      const print = new THREE.Mesh(new THREE.PlaneGeometry(PRINT_W, PRINT_D), mat);
      print.rotation.x = -Math.PI / 2;
      print.position.set(0, 0.052, PRINT_Z);
      print.receiveShadow = true;
      group.add(print);
      this.group.add(group);
      this.arenas.push({ group, floor, rails, base, print: { canvas, tex, mat } });
    });
    this.spot.position.set(0, 9, ARENA_Z + 2);
    this.spot.castShadow = false;
    this.group.add(this.spot, this.spot.target);
    scene.add(this.group);
    this.show(false);
  }

  show(visible: boolean) {
    this.group.visible = visible;
  }

  /** Prints each answer on its tray's floor: the shape, then the text, as big as fits (up to two lines). */
  setAnswers(answers: string[]) {
    this.arenas.forEach((a, i) => {
      const { canvas, tex } = a.print;
      const ctx = canvas.getContext('2d')!;
      const W = canvas.width, H = canvas.height, pad = H * 0.08;
      ctx.clearRect(0, 0, W, H);
      const ink = '#' + a.base.clone().multiplyScalar(0.55).getHexString();
      const text = answers[i] ?? '';
      // The shape: centred at the bottom, white in a rounded box of ink.
      const box = H * 0.3, bx = W / 2 - box / 2, by = H - pad - box;
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.roundRect(bx, by, box, box, box * 0.22);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${box * 0.62}px system-ui, sans-serif`;
      ctx.fillText(ARENAS[i].shape, W / 2, by + box / 2 + box * 0.03);
      // The text above it, centred: biggest size where it fits, in up to three lines.
      ctx.fillStyle = ink;
      const roomW = W - pad * 2, roomH = by - pad * 2, font = (px: number) => `800 ${px}px system-ui, sans-serif`;
      const words = text.split(/\s+/).filter(Boolean);
      const split = (n: number): string[] => {
        // Lines of about even width.
        if (n <= 1 || words.length < n) return [words.join(' ')];
        ctx.font = font(100);
        const target = ctx.measureText(words.join(' ')).width / n, out: string[] = [];
        let line: string[] = [];
        for (const w of words) {
          if (line.length && out.length < n - 1 && ctx.measureText([...line, w].join(' ')).width > target * 1.08) { out.push(line.join(' ')); line = []; }
          line.push(w);
        }
        out.push(line.join(' '));
        return out;
      };
      let best = { size: 0, lines: [text] };
      for (const n of [1, 2, 3]) {
        const lines = split(n);
        ctx.font = font(100);
        const wide = Math.max(...lines.map(l => ctx.measureText(l).width), 1);
        const size = Math.min((roomW / wide) * 100, roomH / (lines.length * 1.08), H * 0.34);
        if (size > best.size * 1.1) best = { size, lines };
      }
      ctx.font = font(best.size);
      const lh = best.size * 1.08, mid = pad + roomH / 2;
      best.lines.forEach((l, k) => ctx.fillText(l, W / 2, mid + (k - (best.lines.length - 1) / 2) * lh, roomW));
      tex.needsUpdate = true;
    });
  }

  /** Lights up the right arena and greys out the rest. null puts them all back to normal. */
  light(correct: number | null) {
    this.lit = correct;
    this.litAt = performance.now();
    this.arenas.forEach((a, i) => {
      const off = correct !== null && i !== correct;
      a.rails.color.copy(off ? a.base.clone().lerp(GREY, 0.75) : a.base);
      a.floor.color.copy(a.base.clone().lerp(new THREE.Color(0xffffff), 0.55));
      if (off) a.floor.color.lerp(GREY, 0.7);
      a.rails.emissive.set(correct === i ? a.base : 0x000000);
      a.floor.emissive.set(correct === i ? a.base : 0x000000);
      a.print.mat.color.set(off ? 0x8f8a82 : 0xffffff);
      a.print.mat.opacity = off ? 0.55 : 1;
    });
    if (correct !== null) {
      this.spot.position.x = this.spot.target.position.x = arenaX(correct);
      this.spot.target.position.z = arenaZ(correct);
      this.spot.position.z = arenaZ(correct) + 2;
    }
  }

  /**
   * Where each player on arena i stands (João, 2026-12-16): semi-random spots around the printed answer, never on it
   * or in front of it (they'd hide it), kept apart so they don't bump, and not directly behind someone (hidden) unless
   * far enough back to show over them. Seeded by who's on the tray, so a re-render puts them in the same spots.
   */
  spots(i: number, ids: string[]): [number, number][] {
    let seed = 2166136261;
    for (const c of ids.join() + i) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const rng = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 2 ** 32;
    const hw = ARENA_W / 2 - 0.55, hd = ARENA_D / 2 - 0.5;
    const px = PRINT_W / 2 + 0.45, pz0 = PRINT_Z - PRINT_D / 2 - 0.45;
    const free = (x: number, z: number) => !(Math.abs(x) < px && z > pz0); // not on the print, nor in front of it
    const placed: [number, number][] = [];
    for (const _ of ids) {
      let best: [number, number] = [0, -hd], score = -Infinity;
      // Best of many random candidates: furthest from the others, with the rules as penalties.
      for (let c = 0; c < 60; c++) {
        const x = (rng() * 2 - 1) * hw, z = (rng() * 2 - 1) * hd;
        if (!free(x, z)) continue;
        let near = 3;
        let penalty = 0;
        for (const [ox, oz] of placed) {
          const dx = Math.abs(x - ox), dz = Math.abs(z - oz);
          near = Math.min(near, Math.hypot(dx, dz));
          if (dx < 0.95) penalty += dz < 2.2 ? 10 : 1.5; // behind (or in front of) someone: only if well apart, and still not liked
        }
        const s = Math.min(near, 2.2) - penalty + rng() * 0.3;
        if (s > score) { score = s; best = [x, z]; }
      }
      placed.push(best);
    }
    return placed.map(([x, z]) => [arenaX(i) + x, arenaZ(i) + z]);
  }

  update() {
    const t = (performance.now() - this.litAt) / 1000;
    // The right arena pulses, and the spotlight swells in.
    this.spot.intensity = this.lit === null ? 0 : Math.min(1, t * 3) * 90;
    this.arenas.forEach((a, i) => {
      const k = this.lit === i ? 0.35 + 0.25 * Math.sin(t * 6) : 0;
      a.rails.emissiveIntensity = a.floor.emissiveIntensity = k;
    });
  }
}
