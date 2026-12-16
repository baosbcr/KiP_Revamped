// The four answer arenas: framed panels on the floor in a 2×2 grid, like KiP (and like the phone's buttons: ▲ ◆ at
// the back, ● ■ in front), in front of the landing strip where players wait. Players walk into the one they picked
// when time is up, and the right one lights up. Each answer is printed on its tray's floor, along the front, like
// KiP: no floating labels. Players stand behind the print, so their feet don't cover it.
import * as THREE from 'three';
import { ARENAS } from '../../shared/protocol.ts';

export const ARENA_W = 3.4;
export const ARENA_D = 2.8;
const PITCH_X = ARENA_W + 0.5;
const PITCH_Z = ARENA_D + 0.8;
/** The middle of the grid. It sits in front of (closer to the camera than) the landing strip. */
export const ARENA_Z = 1.4;
/** The landing strip, behind the grid, where players wait. */
export const WAIT_Z = -2.6;
/** How wide and deep the whole stage is (grid and landing strip), for the camera to frame. */
export const STAGE_WIDTH = 11;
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

/** The printed band along the front of each tray: how deep it is, and its middle (from the tray's centre). */
const PRINT_D = 0.85;
const PRINT_Z = ARENA_D / 2 - 0.08 - PRINT_D / 2;
const PRINT_PX = 160; // canvas pixels per metre

export class ArenaStage {
  readonly group = new THREE.Group();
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
      Object.assign(canvas, { width: Math.round((ARENA_W - 0.2) * PRINT_PX), height: Math.round(PRINT_D * PRINT_PX) });
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, depthWrite: false });
      const print = new THREE.Mesh(new THREE.PlaneGeometry(ARENA_W - 0.2, PRINT_D), mat);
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
      const shapeW = H * 0.62;
      ctx.fillStyle = ink;
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${H * 0.5}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(ARENAS[i].shape, pad + shapeW / 2, H / 2);
      // Biggest size where the text fits in one line, else two.
      const room = W - shapeW - pad * 3, font = (px: number) => `800 ${px}px system-ui, sans-serif`;
      let size = H * 0.46, lines = [text];
      const fits = (ls: string[], px: number) => { ctx.font = font(px); return ls.every(l => ctx.measureText(l).width <= room); };
      while (size > H * 0.24 && !fits(lines, size)) size -= 2;
      if (!fits(lines, size)) {
        const words = text.split(/\s+/);
        let best = [text];
        for (let k = 1; k < words.length; k++) {
          const two = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
          ctx.font = font(100);
          if (Math.max(...two.map(l => ctx.measureText(l).width)) < Math.max(...best.map(l => ctx.measureText(l).width))) best = two;
        }
        lines = best;
        size = H * 0.4;
        while (size > H * 0.14 && !fits(lines, size)) size -= 2;
      }
      ctx.font = font(size);
      ctx.textAlign = 'left';
      const x = pad * 2 + shapeW, lh = size * 1.08;
      lines.forEach((l, k) => ctx.fillText(l, x, H / 2 + (k - (lines.length - 1) / 2) * lh, room));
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
   * Where the k-th of m players stands inside arena i: behind the printed answer, in rows of three (four when it's
   * crowded), filled from the front.
   */
  spot3(i: number, k: number, m: number): [number, number] {
    const per = m > 6 ? 4 : 3;
    const row = Math.floor(k / per);
    const inRow = Math.min(per, m - row * per);
    const col = k % per;
    const front = PRINT_Z - PRINT_D / 2 - 0.35;
    return [arenaX(i) + (col - (inRow - 1) / 2) * (per === 4 ? 0.8 : 1.0), arenaZ(i) + front - row * 0.85];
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
