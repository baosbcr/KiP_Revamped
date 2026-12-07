// What happens to a character on the TV: the Power Play boxes they hold overhead, and the conditions the boxes put
// on them (DESIGN.md, "Box delivery" step 4). Conditions are layers, so any mix of them can be on one character at
// once: a frozen player can still vibrate, spin and glitch. Boxes and conditions never overlap: the host's button
// pops every box (`pop`). White smoke swallows the stack, rolls down over the player, and fades to show them changed.
//
// Three layers do the work:
//  - the body group (between the avatar's root and the model) takes floating, spinning, wobbling and shaking;
//  - a shader patch on every character material takes Gloop's ink, Freeze's frost tint and Sike!'s hologram;
//  - bone tweaks after the animation mixer take the box pose: crouch, and both hands on the bottom box (IK).
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type Condition = 'freeze' | 'gloop' | 'dizzy' | 'shak' | 'sike' | 'bomble';
export const CONDITIONS: Condition[] = ['freeze', 'gloop', 'dizzy', 'shak', 'sike', 'bomble'];

// ---- shader patch ----

export type FxUniforms = ReturnType<typeof fxUniforms>;
export function fxUniforms() {
  return {
    uFxTime: { value: 0 },
    uFxInv: { value: new THREE.Matrix4() }, // world → model space, so the patterns stick to the body
    uFxH: { value: 1 },
    uGloop: { value: 0 },
    uFreeze: { value: 0 },
    uHolo: { value: 0 },
    uHoloA: { value: 1 },
    uGlitch: { value: 0 },
    uGlitchSeed: { value: 0 },
  };
}

const VERT_HEAD = /* glsl */ `
uniform mat4 uFxInv;
uniform float uFxH, uGlitch, uGlitchSeed;
varying vec3 vFxPos;
float fxHash(float n) { return fract(sin(n) * 43758.5453); }
`;
const FRAG_HEAD = /* glsl */ `
uniform float uFxTime, uFxH, uGloop, uFreeze, uHolo, uHoloA;
varying vec3 vFxPos;
float fxHash(float n) { return fract(sin(n) * 43758.5453); }
`;

/** Adds the condition looks to a MeshStandardMaterial's shader. Call from onBeforeCompile. */
export function patchFx(shader: THREE.WebGLProgramParametersWithUniforms, u: FxUniforms) {
  Object.assign(shader.uniforms, u);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
    .replace('#include <skinning_vertex>', /* glsl */ `#include <skinning_vertex>
      vFxPos = (uFxInv * modelMatrix * vec4(transformed, 1.0)).xyz;`)
    // Sike!'s crash: random horizontal slices of the body jump sideways.
    .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
      if (uGlitch > 0.0) {
        float band = floor(vFxPos.y / uFxH * 16.0);
        float on = step(0.55, fxHash(band * 7.13 + uGlitchSeed));
        mvPosition.x += on * (fxHash(band * 1.7 + uGlitchSeed * 3.1) - 0.5) * uGlitch * uFxH * 0.4;
        gl_Position = projectionMatrix * mvPosition;
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
    .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      float fxCover = 0.0;
      // Frost first, so Gloop's ink still shows green on a frozen player.
      if (uFreeze > 0.0) {
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.82, 1.0) * (0.55 + 0.7 * lum), uFreeze * 0.65);
      }
      if (uGloop > 0.0) {
        // Gloop pours from the top of the head; each column round the body drips its own length.
        float ang = atan(vFxPos.z, vFxPos.x);
        float col = floor((ang + PI) / PI2 * 22.0);
        float drip = pow(fxHash(col * 3.7), 2.5) * 0.55;
        float h = vFxPos.y / uFxH;
        float edge = 1.02 - uGloop * (0.38 + drip) + 0.025 * sin(ang * 11.0 + h * 30.0);
        fxCover = smoothstep(edge - 0.012, edge + 0.012, h);
        float blob = 0.5 + 0.5 * sin(vFxPos.x * 31.0 / uFxH + 2.0) * sin(vFxPos.z * 27.0 / uFxH + vFxPos.y * 19.0 / uFxH);
        vec3 slime = mix(vec3(0.22, 0.62, 0.08), vec3(0.50, 0.90, 0.16), blob);
        diffuseColor.rgb = mix(diffuseColor.rgb, slime, fxCover);
      }`)
    .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.15, fxCover);
      roughnessFactor = mix(roughnessFactor, 0.25, uFreeze * 0.7);`)
    .replace('#include <dithering_fragment>', /* glsl */ `#include <dithering_fragment>
      if (uHolo > 0.0) {
        float scan = 0.5 + 0.5 * sin(vFxPos.y / uFxH * 150.0 - uFxTime * 7.0);
        float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.0);
        vec3 holo = vec3(0.30, 0.92, 1.0) * (0.55 + 0.45 * scan + rim);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, holo, uHolo * 0.85);
        gl_FragColor.a *= mix(1.0, clamp((0.22 + 0.3 * scan + 0.6 * rim) * uHoloA, 0.0, 1.0), uHolo);
      }`);
}

// ---- bone helpers ----

const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion();

/** Turns `bone` so that the point `from` (something it carries, like its child) swings onto `to`. World space. */
function aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, weight: number) {
  bone.getWorldPosition(_p);
  _a.subVectors(from, _p).normalize();
  _b.subVectors(to, _p).normalize();
  _q.setFromUnitVectors(_a, _b);
  bone.getWorldQuaternion(_wq);
  bone.parent!.getWorldQuaternion(_pq);
  _q.multiply(_wq).premultiply(_pq.invert()); // local = parent⁻¹ · turn · world
  bone.quaternion.slerp(_q, weight);
  bone.updateMatrixWorld(true);
}

const _u = new THREE.Vector3(), _l = new THREE.Vector3(), _e = new THREE.Vector3(), _n = new THREE.Vector3();
const _k = new THREE.Vector3(), _t = new THREE.Vector3();
/** Two-bone IK: bends upper → lower so `end` lands on `target`, with the middle joint pointing towards `pole`. */
function twoBone(upper: THREE.Object3D, lower: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3,
  pole: THREE.Vector3, weight: number) {
  upper.getWorldPosition(_u); lower.getWorldPosition(_l); end.getWorldPosition(_e);
  const l1 = _u.distanceTo(_l), l2 = _l.distanceTo(_e);
  _n.subVectors(target, _u);
  const d = THREE.MathUtils.clamp(_n.length(), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.999);
  _n.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _k.copy(pole).addScaledVector(_n, -pole.dot(_n)).normalize(); // the pole, square to the reach
  _k.multiplyScalar(out).addScaledVector(_n, along).add(_u); // where the middle joint goes
  _t.copy(_n).multiplyScalar(d).add(_u); // the target, pulled in if it's out of reach
  aim(upper, _l, _k, weight);
  lower.getWorldPosition(_l); end.getWorldPosition(_e);
  aim(lower, _e, _t, weight);
}

/** Finds a bone by name, ignoring the dots and case GLTFLoader may have changed ("upperarm.l" → "upperarml"). */
function bone(model: THREE.Object3D, name: string) {
  const key = name.replace(/[^a-z]/gi, '').toLowerCase();
  let found: THREE.Object3D | undefined;
  model.traverse(o => { if (!found && (o as THREE.Bone).isBone && o.name.replace(/[^a-z]/gi, '').toLowerCase() === key) found = o; });
  return found;
}

// ---- props ----

const boxFaces = new Map<string, THREE.CanvasTexture>();
/** A cardboard box face with tape and a big label ("?" until the boxes are opened). */
function boxFace(label: string) {
  let tex = boxFaces.get(label);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c89257'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#8a5a2b'; g.lineWidth = 14; g.strokeRect(7, 7, 242, 242);
  g.fillStyle = 'rgba(240, 220, 170, 0.75)'; g.fillRect(104, 0, 48, 256);
  g.font = `900 ${label.length > 2 ? 52 : 170}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 12; g.strokeStyle = '#3b2412'; g.strokeText(label, 128, 136, 230);
  g.fillStyle = '#fff'; g.fillText(label, 128, 136, 230);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  boxFaces.set(label, tex);
  return tex;
}

function star(size: number) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? size * 0.45 : size, a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: size * 0.3, bevelEnabled: false });
  g.center();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffb000, emissiveIntensity: 0.6 }));
}

/**
 * The yellow band round Bomble's nuke: four radiation trefoils on hazard yellow. The canvas has the band's own
 * proportions (round the body ÷ band height ≈ 16), so the signs stay round.
 */
function hazardBand() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2c21b'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#1d1d1b';
  for (let k = 0; k < 4; k++) {
    const x = 128 + k * 256, y = 32;
    g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    for (let b = 0; b < 3; b++) {
      const a = -Math.PI / 2 + (b * Math.PI * 2) / 3;
      g.beginPath();
      g.arc(x, y, 26, a - 0.5, a + 0.5);
      g.arc(x, y, 9, a + 0.5, a - 0.5, true);
      g.closePath(); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Bomble's tiny stubby nuke, our own model: a fat, almost round body with a red nose, a hazard band, and four fins
 * held in a square box stabilizer. Built nose-down along +y, so the string ties onto the top of the box tail.
 * `size` is the body's widest diameter. Returns the group, its full height, and `hull`: the body alone (nose to tail,
 * no fins), which is what any hitbox should use later. The fins are for looks.
 */
function nuke(size: number) {
  const k = size / 1.04; // the profile below is 1.04 wide at its fattest
  const L = 1.12; // stretches the profile lengthwise: a touch longer than round
  const flat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, flatShading: true, ...extra });
  const steel = flat(0x5d6b3c), dark = flat(0x3a3f3a, { side: THREE.DoubleSide });
  const lathe = (pts: [number, number][], mat: THREE.Material) =>
    new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * k, y * L * k)), 14), mat);

  const g = new THREE.Group();
  g.add(lathe([[0, 0], [0.22, 0.03], [0.38, 0.1], [0.47, 0.2]], flat(0xd9412b))); // red nose
  const hull = lathe([[0.47, 0.2], [0.5, 0.26], [0.52, 0.38], [0.52, 0.5], [0.48, 0.62], [0.4, 0.73], [0.28, 0.82],
    [0.17, 0.88], [0.15, 0.9]], steel); // the fat body, tapering to the tail
  g.add(hull);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.53 * k, 0.53 * k, 0.21 * k, 14, 1, true),
    flat(0xffffff, { map: hazardBand(), flatShading: false }));
  band.position.y = 0.44 * L * k;
  g.add(band);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * k, 0.15 * k, 0.24 * k, 10), dark);
  tail.position.y = (0.9 * L + 0.1) * k;
  g.add(tail);
  // Four fins from the tail out to a square box: Fat Man's tail, cartoon-sized (a little oversized on purpose).
  const box = 0.74 * k, boxH = 0.32 * k, boxY = (0.9 * L + 0.14) * k;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    // Fins run out through the box's corners and poke past them, so they read in silhouette from any side.
    const d = a + Math.PI / 4, reach = box * 0.72 + 0.12 * k;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035 * k, boxH * 0.95, reach), dark);
    fin.position.set(Math.sin(d) * reach / 2, boxY, Math.cos(d) * reach / 2);
    fin.rotation.y = d;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(box, boxH, 0.03 * k), dark);
    plate.position.set(Math.sin(a) * box / 2, boxY, Math.cos(a) * box / 2);
    plate.rotation.y = a;
    g.add(fin, plate);
  }
  g.traverse(o => { (o as THREE.Mesh).castShadow = true; });
  return { group: g, height: boxY + boxH / 2, hull };
}

/**
 * Bomble's delivery plane: "Dog in plane" by Nikki Morin (Poly Pizza, CC BY 3.0), used as is. Loaded once and
 * shared; each avatar gets a clone, scaled so its length is `size`, nose along +x, centred on its belly.
 */
let dogPlaneGltf: Promise<GLTF> | undefined;
// The model sits turned in its file: its nose points along this axis (measured from the propeller's disc), and the
// propeller (the grey material) spins round it, through this point.
const DOG_NOSE = new THREE.Vector3(0.835, -0.056, -0.547).normalize();
const DOG_PROP_AT = new THREE.Vector3(0.235, -0.339, 0.059);
function dogPlane(size: number) {
  const g = new THREE.Group();
  const made: { group: THREE.Group; prop?: THREE.Mesh } = { group: g };
  (dogPlaneGltf ??= new GLTFLoader().loadAsync('/models/DogPlane.glb')).then(gltf => {
    const m = gltf.scene.clone(true);
    m.quaternion.setFromUnitVectors(DOG_NOSE, new THREE.Vector3(1, 0, 0)); // nose along +x
    m.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      if ((mesh.material as THREE.Material).name === 'mat15') { // the propeller: its own pivot, so it can spin
        mesh.geometry = mesh.geometry.clone().translate(-DOG_PROP_AT.x, -DOG_PROP_AT.y, -DOG_PROP_AT.z);
        mesh.position.add(DOG_PROP_AT);
        made.prop = mesh;
      }
    });
    const fit = new THREE.Group();
    fit.add(m);
    fit.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fit), dims = box.getSize(new THREE.Vector3());
    const s = size / dims.x;
    fit.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    fit.position.set(-c.x * s, -box.min.y * s, -c.z * s); // lowest point (the propeller tip) at y=0
    g.add(fit);
  });
  return made;
}

/** One Bomble dog plane: off, circling, or leaving (`gone` 0..1). `age` counts from when it burst out of the box. */
type Bomber = { plane: ReturnType<typeof dogPlane>; bomb: THREE.Group; state: 'off' | 'on' | 'leaving'; age: number; gone: number; phase: number };

const visible = (o: THREE.Object3D | null): boolean => !o || (o.visible && visible(o.parent));

let smokeTex: THREE.CanvasTexture | undefined;
/** A soft, lumpy white puff. */
function smokeTexture() {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(0.6, `rgba(255,255,255,${a * 0.6})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  };
  blob(64, 64, 56, 0.9);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    blob(64 + Math.cos(a) * 26, 64 + Math.sin(a) * 26, 30, 0.7);
  }
  smokeTex = new THREE.CanvasTexture(c);
  smokeTex.colorSpace = THREE.SRGBColorSpace;
  return smokeTex;
}

type Puff = { sprite: THREE.Sprite; age: number; grow: number; size: number; vel: THREE.Vector3; fadeAt: number };

/** The pop's timeline, in seconds from the button press. */
const POP = { stackCloud: 0, bodyCloud: [0.18, 0.5], boxesGone: 0.3, apply: 0.7, fade: 1.05, fadeTime: 0.7 };

// ---- the effects on one character ----

type Held = { mesh: THREE.Mesh; drop: number; yaw: number; dx: number; label: string };
type Saved = { bone: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; wrotePos: THREE.Vector3; wroteQuat: THREE.Quaternion };

const CROUCH = 0.05; // how far each box pushes them down, as a share of height (up to four boxes)
const ease = (v: number, to: number, rate: number, dt: number) => v + (to - v) * Math.min(1, rate * dt);

export class CharacterFx {
  readonly uniforms = fxUniforms();
  /** Animation speed: 0 while frozen. */
  timeScale = 1;

  private time = 0;
  private stacks = new Map<Condition, number>();
  private weight = new Map<Condition, number>(CONDITIONS.map(c => [c, 0]));
  private held: Held[] = [];
  private popping?: { t: number; contents: Condition[]; spawned: number; boxesGone: boolean; applied: boolean };
  private smoke = new THREE.Group();
  private puffs: Puff[] = [];
  private stackBase = 0; // body-space heights of the stack's bottom and top, for where the smoke goes
  private stackTop = 0;
  private stack = new THREE.Group(); // the boxes, in body space
  private hold = 0; // 0..1: how far the arms are up
  private follow = new THREE.Group(); // moves with the body but doesn't spin with it (nuke, dizzy stars)
  private headTop: number;
  private size = new THREE.Vector3();
  private ice: THREE.Group;
  private stars = new THREE.Group();
  private orbit = 0; // the dog planes' angle round the player
  private bombers: Bomber[] = []; // one dog plane per Bomble stack
  private spin = 0;
  private nextCrash = 1;
  private crash = 0;
  private holoTransparent = false;
  private saved: Saved[] = [];
  private bones: Record<string, THREE.Object3D | undefined>;
  private materials: THREE.Material[] = [];

  private h: number;
  private headWidth: number;
  private headBone?: THREE.Object3D;
  private headAbove: number; // from the head bone up to the top of the head

  constructor(private model: THREE.Object3D, private body: THREE.Group, root: THREE.Group) {
    // Measure the skinned, visible parts only (hidden gear and bind-pose bounds make the plain box far too big).
    model.updateMatrixWorld(true);
    const box = new THREE.Box3(), headBox = new THREE.Box3();
    model.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !visible(mesh)) return;
      box.expandByObject(mesh, true);
      if (/_Head$/.test(mesh.name)) headBox.expandByObject(mesh, true);
    });
    box.getSize(this.size);
    const h = this.h = box.max.y;
    this.headTop = headBox.isEmpty() ? h : headBox.max.y;
    this.headWidth = headBox.isEmpty() ? h * 0.4 : headBox.max.x - headBox.min.x;
    this.uniforms.uFxH.value = h;
    this.headBone = bone(model, 'head');
    this.headAbove = this.headTop - (this.headBone ? model.worldToLocal(this.headBone.getWorldPosition(new THREE.Vector3())).y : 0);
    this.bones = Object.fromEntries(['hips', 'upperarm.l', 'lowerarm.l', 'wrist.l', 'upperarm.r', 'lowerarm.r', 'wrist.r',
      'upperleg.l', 'lowerleg.l', 'foot.l', 'upperleg.r', 'lowerleg.r', 'foot.r'].map(n => [n, bone(model, n)]));

    body.add(this.stack);
    root.add(this.follow);
    this.follow.add(this.smoke);

    // Freeze: a block of ice round the body. It hangs off the body group, so the ice shakes and spins with them.
    this.ice = new THREE.Group();
    const w = Math.max(this.size.x, this.size.z) * 1.08, ih = this.headTop * 1.06;
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, ih, w * 0.85), new THREE.MeshPhysicalMaterial({
      color: 0xd8f1ff, roughness: 0.12, transmission: 0.92, thickness: 0.4 * h, ior: 1.31,
      attenuationColor: new THREE.Color(0x7cc6f2), attenuationDistance: 1.2 * h, transparent: true,
      depthWrite: false, // so the pop's smoke still shows inside the block
    }));
    block.position.y = ih / 2;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(block.geometry),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
    edges.position.copy(block.position);
    this.ice.add(block, edges);
    this.ice.visible = false;
    body.add(this.ice);

    // Dizzy Wizzy: stars round the head.
    for (let i = 0; i < 3; i++) this.stars.add(star(h * 0.06));
    this.stars.visible = false;
    this.follow.add(this.stars);

  }

  /** Every material the patch went into, so the hologram can switch them to see-through. */
  track(material: THREE.Material) { this.materials.push(material); }

  /** How many of this condition they have (0 = off). Stacks deepen it: more ink, more shaking, more axes. */
  set(c: Condition, stacks: number) {
    if (stacks > 0) this.stacks.set(c, stacks); else this.stacks.delete(c);
  }

  get conditions() { return new Map(this.stacks); }

  /** The boxes they're holding, bottom first. Labels show on the faces ("?" while unopened). */
  setBoxes(labels: string[]) {
    while (this.held.length > labels.length) {
      const top = this.held.pop()!;
      this.stack.remove(top.mesh);
      (top.mesh.material as THREE.Material[]).forEach(m => m.dispose());
    }
    labels.forEach((label, i) => {
      let held = this.held[i];
      if (!held) {
        const s = this.boxSize;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), []);
        mesh.castShadow = true;
        held = { mesh, drop: 0, yaw: (Math.random() - 0.5) * 0.5, dx: (Math.random() - 0.5) * 0.06 * this.h, label: '' };
        if (i === 0) { held.yaw *= 0.2; held.dx = 0; }
        this.held.push(held);
        this.stack.add(mesh);
      }
      if (held.label !== label) {
        held.label = label;
        const side = new THREE.MeshStandardMaterial({ map: boxFace(label), roughness: 0.9 });
        const plain = new THREE.MeshStandardMaterial({ map: boxFace(''), roughness: 0.9 });
        (held.mesh.material as THREE.Material[]).forEach?.(m => m.dispose());
        held.mesh.material = [side, side, plain, plain, side, side];
      }
    });
  }

  get boxes() { return this.held.length; }

  /**
   * The host's button. White smoke bursts out of the box stack, rolls down until the whole player is covered, and
   * the boxes vanish inside it. Then the smoke fades and shows the player with what was in the boxes already on them.
   * Each box adds one stack of its condition (two Gloop boxes make Gloop ×2), up to three.
   */
  pop(contents: Condition[]) {
    if (!this.held.length && !contents.length) return;
    this.popping = { t: 0, contents, spawned: 0, boxesGone: false, applied: false };
  }

  /** A puff at body-space height y, `spread` wide, that swells to `size`. */
  private puff(y: number, spread: number, size: number, fadeAt: number) {
    const mat = new THREE.SpriteMaterial({ map: smokeTexture(), transparent: true, depthWrite: false, opacity: 0 });
    mat.color.setScalar(0.88 + Math.random() * 0.12);
    mat.rotation = Math.random() * Math.PI * 2;
    const sprite = new THREE.Sprite(mat);
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    // A forward bias, so the camera side of the player is the first to be covered.
    sprite.position.set(Math.cos(a) * r, y, Math.abs(Math.sin(a)) * r * 0.8 + 0.1 * this.h);
    sprite.scale.setScalar(size * 0.3);
    sprite.renderOrder = 2;
    this.smoke.add(sprite);
    const out = sprite.position.clone().setY(0).normalize().multiplyScalar(0.25 * this.h);
    this.puffs.push({ sprite, age: 0, grow: 0.22 + Math.random() * 0.1, size, vel: out.setY(0.08 * this.h), fadeAt });
  }

  private updatePop(dt: number) {
    const p = this.popping;
    if (p) {
      p.t += dt;
      const h = this.h, w = Math.max(this.headWidth, this.size.x * 0.6);
      if (p.spawned === 0 && p.t >= POP.stackCloud) {
        // Swallow the stack first.
        const mid = (this.stackBase + this.stackTop) / 2, tall = Math.max(this.stackTop - this.stackBase, 0.4 * h);
        for (let i = 0; i < 10; i++) this.puff(mid + (Math.random() - 0.5) * tall, w * 0.5, w * (0.9 + Math.random() * 0.5), POP.fade + Math.random() * 0.3);
        p.spawned = 1;
      }
      // Then roll down over the body, top to bottom.
      const [from, to] = POP.bodyCloud;
      while (p.spawned < 27 && p.t >= from + ((to - from) * (p.spawned - 1)) / 26) {
        const k = (p.spawned - 1) / 25;
        const y = THREE.MathUtils.lerp(this.headTop, 0.12 * h, k);
        this.puff(y, w * 0.6, w * (1.05 + Math.random() * 0.45), POP.fade + Math.random() * 0.35);
        p.spawned++;
      }
      if (!p.boxesGone && p.t >= POP.boxesGone) { p.boxesGone = true; this.setBoxes([]); }
      if (!p.applied && p.t >= POP.apply) {
        // Hidden in the smoke: the conditions go on fully formed, so the reveal shows the finished look.
        p.applied = true;
        for (const c of p.contents) {
          this.set(c, Math.min(3, (this.stacks.get(c) ?? 0) + 1));
          this.weight.set(c, 1);
        }
        this.hold = 0;
      }
      if (p.t > POP.fade + 0.35 + POP.fadeTime) this.popping = undefined;
    }

    this.puffs = this.puffs.filter(pf => {
      pf.age += dt;
      const s = pf.sprite, m = s.material;
      const grown = 1 - Math.exp(-pf.age / pf.grow * 2.2);
      s.scale.setScalar(pf.size * (0.3 + 0.7 * grown + 0.15 * Math.max(0, pf.age - pf.fadeAt)));
      s.position.addScaledVector(pf.vel, dt * (1 - grown * 0.8));
      m.rotation += dt * 0.4;
      const fade = Math.max(0, (pf.age - pf.fadeAt) / POP.fadeTime);
      m.opacity = Math.min(1, pf.age / 0.1) * (1 - fade);
      if (fade < 1) return true;
      this.smoke.remove(s);
      m.dispose();
      return false;
    });
  }

  /** A little narrower than the big chibi head, so the face stays in view under it. */
  private get boxSize() { return this.headWidth * 0.9; }

  private level(c: Condition) { return this.weight.get(c)!; }

  /** Runs after the mixer has posed the skeleton this frame. */
  update(dt: number) {
    const t = (this.time += dt);
    const u = this.uniforms;
    for (const c of CONDITIONS) this.weight.set(c, ease(this.weight.get(c)!, this.stacks.has(c) ? 1 : 0, c === 'gloop' ? 1.6 : 4, dt));
    const n = (c: Condition) => this.stacks.get(c) ?? 0;

    // Undo last frame's bone tweaks where no animation track overwrote them, so they never pile up.
    for (const s of this.saved) {
      if (s.bone.position.equals(s.wrotePos)) s.bone.position.copy(s.pos);
      if (s.bone.quaternion.equals(s.wroteQuat)) s.bone.quaternion.copy(s.quat);
    }
    this.saved = [];

    this.updatePop(dt);

    // Freeze: the ice block falls onto them from above, and the pose stops dead (eases back in when it thaws).
    const freeze = this.level('freeze');
    this.timeScale = 1 - freeze;
    u.uFreeze.value = freeze;
    this.ice.visible = freeze > 0.01;
    this.ice.position.y = (1 - freeze) ** 2 * this.h * 3;

    // ---- the body group: float, spin, wobble, shake, glitch ----
    const b = this.body;
    b.position.set(0, 0, 0);
    b.rotation.set(0, 0, 0);
    const dizzy = this.level('dizzy'), dz = n('dizzy');
    if (dizzy > 0.001) {
      b.position.y += dizzy * this.h * (0.22 + 0.05 * Math.sin(t * 2.1));
      this.spin += dt * dizzy * (1.6 + 0.6 * Math.max(0, dz - 1));
      b.rotation.y = this.spin;
      b.rotation.z = dizzy * 0.22 * Math.sin(t * 2.6);
      if (dz >= 2) b.rotation.x = dizzy * 0.2 * Math.sin(t * 1.9 + 1);
      if (dz >= 3) b.rotation.z += dizzy * 0.15 * Math.sin(t * 4.3);
    } else {
      this.spin = THREE.MathUtils.euclideanModulo(this.spin + Math.PI, Math.PI * 2) - Math.PI;
      this.spin = ease(this.spin, 0, 4, dt);
      b.rotation.y = this.spin;
    }
    const shak = this.level('shak');
    if (shak > 0.001) {
      const amp = shak * this.h * 0.022 * Math.pow(Math.max(1, n('shak')), 0.7);
      b.position.x += (Math.random() - 0.5) * amp;
      b.position.z += (Math.random() - 0.5) * amp;
      b.position.y += Math.random() * amp * 0.5;
      b.rotation.z += (Math.random() - 0.5) * amp * 0.9 / this.h;
    }

    // Sike!: a flickering hologram that crashes (slices jump, it blinks out) every couple of seconds.
    const holo = this.level('sike');
    u.uHolo.value = holo;
    if (holo > 0.001) {
      this.nextCrash -= dt;
      if (this.nextCrash <= 0) { this.crash = 0.35 + Math.random() * 0.2; this.nextCrash = (2.6 + Math.random() * 1.5) / Math.max(1, n('sike')); }
      this.crash = Math.max(0, this.crash - dt);
      const crashing = this.crash > 0;
      u.uGlitch.value = crashing ? holo : holo * (Math.random() < 0.04 ? 0.4 : 0);
      if (crashing || Math.random() < 0.05) u.uGlitchSeed.value = Math.floor(Math.random() * 1000);
      u.uHoloA.value = crashing ? (Math.random() < 0.4 ? 0.1 : 1.2) : 0.9 + 0.1 * Math.sin(t * 40);
      if (crashing) b.position.x += (Math.random() < 0.3 ? (Math.random() - 0.5) * 0.12 * this.h : 0) * holo;
    } else {
      u.uGlitch.value = 0;
    }
    if ((holo > 0.001) !== this.holoTransparent) {
      this.holoTransparent = holo > 0.001;
      for (const m of this.materials) { m.transparent = this.holoTransparent; m.needsUpdate = true; }
    }

    u.uGloop.value = this.level('gloop') * Math.min(1.25, 0.65 + 0.25 * (n('gloop') - 1));
    u.uFxTime.value = t;

    // ---- boxes: crouch and both hands on the bottom box ----
    const target = this.held.length ? 1 : 0;
    this.hold = ease(this.hold, target, 5, dt);
    const crouch = this.hold * CROUCH * this.h * Math.min(4, Math.max(1, this.held.length));
    const s = this.boxSize;
    this.follow.position.copy(b.position);
    this.follow.parent!.updateWorldMatrix(true, true);
    const posing = this.hold > 0.002;
    if (posing) this.crouch(crouch);
    // The stack rides on the head as it is this frame, so it sits on it and bobs with it.
    const headY = this.headBone
      ? this.body.worldToLocal(this.headBone.getWorldPosition(_c)).y + this.headAbove
      : this.headTop - crouch;
    const base = headY + s * 0.5 - 0.03 * this.h; // centre of the bottom box, pressed a little into the hair
    this.stackBase = base - s * 0.5;
    this.stackTop = base + Math.max(0, this.held.length - 0.5) * s;
    const sway = Math.sin(t * 1.4) * 0.012 * Math.max(0, this.held.length - 1);
    this.held.forEach((hb, i) => {
      hb.drop = Math.min(1, hb.drop + dt * 2.2);
      const fall = (1 - hb.drop) ** 2 * this.h * 2.5; // drops in from above
      hb.mesh.position.set(hb.dx + sway * i * this.h, base + i * s * 0.98 + fall, 0);
      hb.mesh.rotation.set(0, hb.yaw, sway * i * 0.6);
    });

    if (posing) {
      this.reach(base - s * 0.5, s * 0.5);
      for (const sv of this.saved) { sv.wrotePos.copy(sv.bone.position); sv.wroteQuat.copy(sv.bone.quaternion); }
    }

    // ---- props above the head ----
    const top = headY + this.held.length * s + 0.05 * this.h;
    this.stars.visible = dizzy > 0.01;
    if (this.stars.visible) {
      this.stars.position.y = headY + 0.02 * this.h + (1 - dizzy) ** 2 * this.h * 2; // they fall in from above
      this.stars.children.forEach((st, i) => {
        const a = t * 3 + (i * Math.PI * 2) / 3;
        st.position.set(Math.cos(a) * 0.32 * this.h, Math.sin(t * 5 + i) * 0.03 * this.h, Math.sin(a) * 0.32 * this.h);
        st.rotation.y = t * 4 + i;
        st.scale.setScalar(dizzy);
      });
    }
    this.updateBomb(dt, t, top);

    this.model.updateMatrixWorld(true);
    u.uFxInv.value.copy(this.model.matrixWorld).invert();
  }

  /**
   * Bomble. The dog plane bursts out of the popped box (it's in the smoke) with the nuke strapped flat under its
   * belly, climbs out to a lazy circle over their head and keeps circling, wobbling under the weight. When Bomble
   * ends it spirals off and away.
   */
  private updateBomb(dt: number, t: number, top: number) {
    const h = this.h, n = this.stacks.get('bomble') ?? 0;
    while (this.bombers.length < n) this.bombers.push(this.makeBomber());
    this.orbit += dt * 1.4;
    const R = 0.28 * h, cruise = top + 0.6 * h; // a tight circle, right over their head
    this.bombers.forEach((b, i) => {
      const on = i < n;
      if (on && b.state !== 'on') { if (b.state === 'off') b.age = 0; b.state = 'on'; } // a leaving one turns back
      if (!on && b.state === 'on') { b.state = 'leaving'; b.gone = 0; }
      if (b.state === 'leaving' && (b.gone += dt / 1.2) >= 1) b.state = 'off';
      const pg = b.plane.group;
      pg.visible = b.state !== 'off';
      if (!pg.visible) return;
      b.age += dt;
      if (on) b.phase += (((i * Math.PI * 2) / n) - b.phase) * Math.min(1, dt * 2); // spread out evenly round the circle

      const u = Math.min(1, b.age / 0.9), out = u * u * (3 - 2 * u); // climbing out of the box
      const away = b.state === 'leaving' ? b.gone ** 2 : 0; // spiralling off
      const a = this.orbit + b.phase + away * 3, r = R * out + away * 8 * h;
      // Swoops: up and down twice a lap, nose following the slope, and the bank comes and goes, so the TV sees its
      // belly, its top and both sides.
      const lift = 0.1 * h * out, dy = Math.sin(2 * a) * lift;
      pg.position.set(Math.cos(a) * r,
        top + 0.15 * h + (cruise + i * 0.06 * h - top - 0.15 * h) * out + away * 2 * h + dy + Math.sin(t * 3 + i) * 0.02 * h,
        Math.sin(a) * r);
      pg.rotation.y = Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI; // nose along the circle
      pg.rotation.x = out * (0.45 + 0.4 * Math.sin(a + 0.8)) + Math.sin(t * 5 + i) * 0.05; // banked into the turn, more or less, wobbling
      pg.rotation.z = Math.atan2(2 * Math.cos(2 * a) * lift, Math.max(R * out, 0.05 * h)) + 0.3 * (1 - out) + 0.3 * away; // nose with the slope
      pg.scale.setScalar(0.3 + 0.7 * out);
      b.bomb.rotation.x = Math.sin(t * 4 + 1 + i) * 0.05; // the straps aren't great
      b.plane.prop?.quaternion.setFromAxisAngle(DOG_NOSE, t * 40 + i);
    });
  }

  /**
   * A Bomble dog plane: it bursts out of the popped box with the nuke strapped under its belly, lying along it, and
   * circles over their head for as long as Bomble lasts.
   */
  private makeBomber(): Bomber {
    const h = this.h, made = nuke(h * 0.17), k = (h * 0.17) / 1.04;
    const nukeObj = made.group;
    const strap = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8 });
    for (const [y, r] of [[0.3, 0.51], [0.68, 0.45]]) { // two straps round the body, each with a peg up to the belly
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * k, 0.025 * k, 6, 16), strap);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y * 1.12 * k;
      const peg = new THREE.Mesh(new THREE.BoxGeometry(0.16 * k, 0.05 * k, 0.08 * k), strap);
      peg.position.set((r + 0.07) * k, y * 1.12 * k, 0);
      nukeObj.add(ring, peg);
    }
    nukeObj.rotation.z = Math.PI / 2; // nose-down along y → nose forward along +x, the plane's way
    nukeObj.position.x = made.height / 2;
    const bomb = new THREE.Group();
    bomb.add(nukeObj);
    bomb.position.set(-0.1 * k, -0.3 * k, 0); // tucked up against the belly (the propeller hangs lower than it)
    const plane = dogPlane(h * 0.33); // tiny: about the nuke's size
    plane.group.add(bomb);
    plane.group.rotation.order = 'YXZ'; // heading, then bank, then pitch
    plane.group.visible = false;
    this.follow.add(plane.group);
    return { plane, bomb, state: 'off', age: 0, gone: 0, phase: 0 };
  }

  /** Remembers a bone before a tweak, so the next frame can undo it if the animation doesn't overwrite it. */
  private remember(bone: THREE.Object3D) {
    this.saved.push({ bone, pos: bone.position.clone(), quat: bone.quaternion.clone(), wrotePos: new THREE.Vector3(), wroteQuat: new THREE.Quaternion() });
  }

  /** Crouches by `drop`, feet planted. */
  private crouch(drop: number) {
    const B = this.bones;
    const hips = B.hips;
    if (!hips) return;
    const touched = Object.values(B).filter((x): x is THREE.Object3D => !!x);
    touched.forEach(x => this.remember(x));

    const feet = (['l', 'r'] as const).map(side => {
      const foot = B[`foot.${side}`];
      return foot && { side, pos: foot.getWorldPosition(new THREE.Vector3()), quat: foot.getWorldQuaternion(new THREE.Quaternion()) };
    });

    // Push the hips down in world space.
    hips.getWorldPosition(_c);
    _c.y -= drop * this.body.getWorldScale(_a).y;
    hips.position.copy(hips.parent!.worldToLocal(_c));
    hips.updateMatrixWorld(true);

    const fwd = new THREE.Vector3(0, 0, 1).transformDirection(this.body.matrixWorld);
    for (const f of feet) {
      if (!f) continue;
      const up = B[`upperleg.${f.side}`], low = B[`lowerleg.${f.side}`], foot = B[`foot.${f.side}`]!;
      if (!up || !low) continue;
      twoBone(up, low, foot, f.pos, fwd, 1);
      foot.parent!.getWorldQuaternion(_pq);
      foot.quaternion.copy(_pq.invert().multiply(f.quat));
      foot.updateMatrixWorld(true);
    }
  }

  /** Reaches both hands towards the bottom corners of the box. */
  private reach(handY: number, halfBox: number) {
    const B = this.bones;
    for (const side of ['l', 'r'] as const) {
      const up = B[`upperarm.${side}`], low = B[`lowerarm.${side}`], end = B[`wrist.${side}`];
      if (!up || !low || !end) continue;
      const sign = Math.sign(this.body.worldToLocal(up.getWorldPosition(_c)).x) || 1;
      // Short chibi arms can't reach over that big head: they brace up and out towards the bottom corners.
      const hand = this.body.localToWorld(new THREE.Vector3(sign * (halfBox + 0.08 * this.h), handY, 0));
      const pole = new THREE.Vector3(sign, -0.2, -0.6).transformDirection(this.body.matrixWorld);
      twoBone(up, low, end, hand, pole, this.hold);
    }
  }

  dispose() {
    this.setBoxes([]);
    this.follow.removeFromParent();
  }
}
