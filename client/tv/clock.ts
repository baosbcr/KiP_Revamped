// One part of a player's points in the tally (DESIGN.md, Open questions: score readouts): a little vintage digital
// alarm clock, light plastic case, dark window, halogen digits, and what the part is printed under the window. It
// always faces the camera. It counts up from zero, a flip at a time.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { drawReadout, readoutSize, signed } from './halogen.ts';

/** World size of the case (m). Narrow enough that two sit side by side over one head. */
export const CLOCK_W = 0.86;
export const CLOCK_H = 0.5;
const CLOCK_D = 0.26, CELLS = 5;

const caseGeo = new RoundedBoxGeometry(CLOCK_W, CLOCK_H, CLOCK_D, 4, 0.075);
/**
 * Case colours: each part of the points has its own look (João, 2026-12-16): white for the absolute part (place), black
 * for the relative one (speed), the original cream for the merged points.
 */
export type ClockLook = 'white' | 'black' | 'cream' | 'gold' | 'violet' | 'green';
const LOOKS: Record<ClockLook, { body: number; trim: number; caption: string }> = {
  white: { body: 0xf7f7f4, trim: 0xd9d9d4, caption: '#7a7a74' },
  black: { body: 0x242220, trim: 0x111010, caption: '#b9b0a0' },
  cream: { body: 0xefe6d2, trim: 0xcdbf9f, caption: '#6d6250' },
  // The buffs' own clocks (a suggestion, 2026-12-16): Doubler gold, Points Party violet, Bet green.
  gold: { body: 0xe2b23c, trim: 0xb3862a, caption: '#5c4210' },
  violet: { body: 0x8a5cd6, trim: 0x6640a8, caption: '#efe4ff' },
  green: { body: 0x4fa86a, trim: 0x357a4b, caption: '#e6f7ea' },
};
/** A negative merged total turns the case red (João, 2026-12-16). */
const redMat = new THREE.MeshStandardMaterial({ color: 0xd23a32, roughness: 0.5 });
const mats = Object.fromEntries(Object.entries(LOOKS).map(([k, l]) => [k, {
  body: new THREE.MeshStandardMaterial({ color: l.body, roughness: k === 'black' ? 0.4 : 0.55 }),
  trim: new THREE.MeshStandardMaterial({ color: l.trim, roughness: 0.6 }),
}])) as Record<ClockLook, { body: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial }>;
const buttonGeo = new RoundedBoxGeometry(0.18, 0.05, 0.08, 2, 0.02);

export class AlarmClock {
  readonly root = new THREE.Group();
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private captionTex: THREE.CanvasTexture;
  private text = '';
  private dim = false;
  private body!: THREE.Mesh;
  private caseMat!: THREE.Material;

  constructor(caption: string, look: ClockLook = 'cream') {
    const { body: caseMat, trim: trimMat } = mats[look];
    const { w, h } = readoutSize(CELLS, 96);
    Object.assign(this.canvas, { width: w, height: h });
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const body = new THREE.Mesh(caseGeo, caseMat);
    this.body = body;
    this.caseMat = caseMat;
    // The window: unlit, so the digits glow whatever the light. It sits high, with the caption under it.
    const fw = CLOCK_W * 0.84, fh = fw * (h / w);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    face.position.set(0, CLOCK_H / 2 - 0.05 - fh / 2, CLOCK_D / 2 + 0.002);
    const cap = document.createElement('canvas');
    Object.assign(cap, { width: 256, height: 40 });
    const ctx = cap.getContext('2d')!;
    ctx.fillStyle = LOOKS[look].caption;
    ctx.font = '800 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '4px';
    // Longer captions (BET and a name) shrink to fit.
    const size = Math.min(28, Math.floor(28 * 236 / Math.max(1, ctx.measureText(caption.toUpperCase()).width)));
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.fillText(caption.toUpperCase(), 128, 21);
    this.captionTex = new THREE.CanvasTexture(cap);
    this.captionTex.colorSpace = THREE.SRGBColorSpace;
    const capH = 0.08;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(capH * 6.4, capH),
      new THREE.MeshStandardMaterial({ map: this.captionTex, transparent: true, roughness: 0.6 }));
    label.position.set(0, face.position.y - fh / 2 - 0.012 - capH / 2, CLOCK_D / 2 + 0.002);
    const button = new THREE.Mesh(buttonGeo, trimMat);
    button.position.y = CLOCK_H / 2 + 0.02;
    this.root.add(body, face, label, button);
    for (const m of [body, button]) m.castShadow = true;
    this.root.visible = false;
    this.set(0);
  }

  /** Shows a value, signed. `dim` blanks the lit digits (a penalty's blink). Returns true if the digits changed. */
  set(points: number, dim = false) {
    const text = signed(points);
    if (text === this.text && dim === this.dim) return false;
    const changed = text !== this.text;
    this.text = text;
    this.dim = dim;
    drawReadout(this.canvas, text, CELLS, { dim }); // all seven segments per digit, unlit ones faint
    this.tex.needsUpdate = true;
    return changed;
  }

  /** Red case (a negative total), or back to its own colour. */
  red(on: boolean) {
    this.body.material = on ? redMat : this.caseMat;
  }

  dispose() {
    this.root.removeFromParent();
    this.tex.dispose();
    this.captionTex.dispose();
    for (const i of [1, 2]) (this.root.children[i] as THREE.Mesh).geometry.dispose();
  }
}
