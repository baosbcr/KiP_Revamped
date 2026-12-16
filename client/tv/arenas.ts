// The four answer arenas: framed panels on the floor in a 2×2 grid, like KiP (and like the phone's buttons: ▲ ◆ at
// the back, ● ■ in front), in front of the landing strip where players wait. Players walk into the one they picked
// when time is up, and the right one lights up.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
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
  label: HTMLDivElement;
}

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
      const label = document.createElement('div');
      label.className = 'arena-label';
      label.style.setProperty('--a', a.color);
      const tag = new CSS2DObject(label);
      tag.position.set(0, 0.1, ARENA_D / 2 + 0.25);
      tag.center.set(0.5, 0); // hang the label below the front rail
      group.add(tag);
      this.group.add(group);
      this.arenas.push({ group, floor, rails, base, label });
    });
    this.spot.position.set(0, 9, ARENA_Z + 2);
    this.spot.castShadow = false;
    this.group.add(this.spot, this.spot.target);
    scene.add(this.group);
    this.show(false);
  }

  show(visible: boolean) {
    this.group.visible = visible;
    for (const a of this.arenas) a.label.hidden = !visible;
  }

  setAnswers(answers: string[]) {
    this.arenas.forEach((a, i) => {
      a.label.replaceChildren();
      const shape = document.createElement('b');
      shape.textContent = ARENAS[i].shape;
      a.label.append(shape, answers[i] ?? '');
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
      a.label.classList.toggle('right', correct === i);
      a.label.classList.toggle('off', off);
    });
    if (correct !== null) {
      this.spot.position.x = this.spot.target.position.x = arenaX(correct);
      this.spot.target.position.z = arenaZ(correct);
      this.spot.position.z = arenaZ(correct) + 2;
    }
  }

  /** Where the k-th of m players stands inside arena i: rows of three, filled from the front. */
  spot3(i: number, k: number, m: number): [number, number] {
    const row = Math.floor(k / 3);
    const inRow = Math.min(3, m - row * 3);
    const col = k % 3;
    return [arenaX(i) + (col - (inRow - 1) / 2) * 1.0, arenaZ(i) + 0.75 - row * 0.85];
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
