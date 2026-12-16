// A player's character on the TV: one shared KayKit rig, cloned per player, tinted in their colour.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { CharacterFx, patchFx, type Condition } from './effects.ts';
import { Nibblers, tvRatsFor } from './rats.ts';

const GEAR = /Shield|Sword|Helmet|Cape/;
const TINTED = /_(Body|ArmLeft|ArmRight|LegLeft|LegRight)$/;
const LOOPING = /Idle|Walking|Running|ing$/;
export const IDLE = 'Unarmed_Idle';
const WALK = 'Walking_A';
/** The walk clip's own pace, in character heights a second, at which the feet don't slide (by eye). */
const WALK_PACE = 0.75;
const TURN_RATE = 10; // how fast they turn to face where they're going (per second)

/**
 * Recolours a KayKit part: the texture keeps only its brightness (the shading detail), and material.color supplies
 * the hue. A plain multiply can't do this, because the armour texture is a dark steel that turns yellow into olive.
 */
function recolor(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
    #ifdef USE_MAP
      vec4 texel = texture2D(map, vMapUv);
      float lum = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
      diffuseColor.rgb *= clamp(pow(lum, 0.45) * 1.35, 0.0, 1.2);
      diffuseColor.a *= texel.a;
    #endif
  `);
}

// ---- face mask: a slightly curved paper cut-out stuck to the head bone (see DESIGN.md, "flat mask style") ----
const MASK_CURVE = 0.32;
const MASK_GEOMETRY = (() => {
  const g = new THREE.PlaneGeometry(1, 1, 24, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -MASK_CURVE * p.getX(i) ** 2); // edges bend back around the head
  g.computeVertexNormals();
  return g;
})();

/** A circle with a white paper border, and the photo clipped inside it. */
function faceCanvas(img?: CanvasImageSource & { width: number; height: number }) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(256, 256, 250, 0, Math.PI * 2); g.fill();
  if (img) {
    g.save();
    g.beginPath(); g.arc(256, 256, 226, 0, Math.PI * 2); g.clip();
    const s = Math.max(452 / img.width, 452 / img.height);
    g.drawImage(img, 256 - (img.width * s) / 2, 256 - (img.height * s) / 2, img.width * s, img.height * s);
    g.restore();
  }
  return c;
}
let maskAlpha: THREE.CanvasTexture | undefined; // white disc = the mask's outline, shared by every cardboard back

let template: Promise<GLTF> | undefined;
export const loadCharacter = (url = '/models/Knight.glb') => (template ??= new GLTFLoader().loadAsync(url));

export class Avatar {
  readonly root = new THREE.Group();
  /** Between root and model: the conditions float, spin and shake this, never root (walking and facing). */
  readonly body = new THREE.Group();
  readonly fx: CharacterFx;
  readonly height: number;
  private mixer: THREE.AnimationMixer;
  readonly actions = new Map<string, THREE.AnimationAction>();
  private current?: THREE.AnimationAction;
  private queue: string[] = [];
  private tinted: THREE.MeshStandardMaterial[] = [];
  private label = document.createElement('div');
  private mask = new THREE.Group();
  private maskFront = new THREE.MeshStandardMaterial({ alphaTest: 0.5, roughness: 0.85, side: THREE.FrontSide });
  private maskBack = new THREE.MeshStandardMaterial({ color: 0xb38b5d, alphaTest: 0.5, roughness: 1, side: THREE.BackSide });
  private maskLoad = 0; // guards against an older photo finishing its load after a newer one
  private pop = document.createElement('div');
  private target?: THREE.Vector3;
  private speed = 2;
  private arrive: string[] = [];
  private facing = 0; // the heading they turn towards; 0 faces the camera

  constructor(gltf: GLTF) {
    const model = clone(gltf.scene);
    const own: THREE.MeshStandardMaterial[] = [];
    model.traverse(o => {
      if (GEAR.test(o.name)) o.visible = false;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinned bounds don't follow the animation
      // Every part gets its own material, so one player's conditions never show on another.
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      mesh.material = mat;
      own.push(mat);
      if (TINTED.test(mesh.name)) this.tinted.push(mat);
    });
    this.root.add(this.body);
    this.body.add(model);
    model.updateMatrixWorld(true);
    this.height = new THREE.Box3().setFromObject(model).max.y;
    this.fx = new CharacterFx(model, this.body, this.root);
    this.buildMask(model);
    for (const mat of [...own, this.maskFront, this.maskBack]) {
      const tinted = this.tinted.includes(mat);
      mat.onBeforeCompile = shader => { if (tinted) recolor(shader); patchFx(shader, this.fx.uniforms); };
      mat.customProgramCacheKey = () => (tinted ? 'fx-tinted' : 'fx');
      this.fx.track(mat);
    }

    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.mixer.addEventListener('finished', e => {
      if (e.action !== this.current || !this.queue.length) return;
      const [next, ...rest] = this.queue;
      this.play(next, ...rest);
    });

    this.label.className = 'nameplate';
    const tag = new CSS2DObject(this.label);
    tag.position.set(0, this.height + 0.15, 0);
    this.root.add(tag);

    // The renderer positions the outer element with a transform, so the animation runs on an inner one.
    this.pop.className = 'pop';
    const popBox = document.createElement('div');
    popBox.append(this.pop);
    const pop = new CSS2DObject(popBox);
    pop.position.set(0, this.height + 0.7, 0);
    this.root.add(pop);
  }

  /** Puts them somewhere at once (a TV reload), facing the camera. */
  place(x: number, z: number) {
    this.target = undefined;
    this.root.position.set(x, 0, z);
    this.root.rotation.y = this.facing = 0;
  }

  /**
   * Walks to (x, z) so as to arrive in about `seconds`, then turns to the camera and plays `arrive` (idle by default).
   * Already there: just plays `arrive`.
   */
  walkTo(x: number, z: number, seconds = 1.6, ...arrive: string[]) {
    const to = new THREE.Vector3(x, 0, z);
    if (this.target && this.target.distanceTo(to) < 0.05) return; // already on the way
    const dist = to.distanceTo(this.root.position);
    this.arrive = arrive.length ? arrive : [IDLE];
    if (dist < 0.05) {
      if (this.target) { this.target = undefined; this.facing = 0; }
      if (arrive.length) this.play(...(arrive as [string, ...string[]]));
      return;
    }
    const walking = !!this.target;
    this.target = to;
    this.speed = Math.min(4, Math.max(1.2, dist / seconds));
    if (!walking) {
      this.play(WALK);
      // Everyone starts on a different foot, so a crowd walking off together doesn't march in step.
      const walk = this.actions.get(WALK);
      if (walk) walk.time = Math.random() * walk.getClip().duration;
    }
    // Steps match the speed (João, 2026-12-16: further walkers looked like they slid with the same steps).
    const walk = this.actions.get(WALK);
    if (walk) walk.timeScale = Math.min(2.2, Math.max(0.6, this.speed / (this.height * WALK_PACE)));
  }

  get walking() { return !!this.target; }

  /** A "+750" that floats up above the head. */
  showGain(points: number) {
    this.pop.textContent = points > 0 ? `+${points.toLocaleString('en')}` : '';
    this.pop.classList.remove('show');
    void this.pop.offsetWidth; // restart the CSS animation
    if (points > 0) this.pop.classList.add('show');
  }

  /** Plays clips in order. Every clip but the last plays once. The last one loops if it's a looping kind. */
  play(name: string, ...then: string[]) {
    const next = this.actions.get(name);
    if (!next) return;
    this.queue = then;
    next.reset();
    next.setLoop(!then.length && LOOPING.test(name) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = true;
    next.play();
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, 0.25, false);
    this.current = next;
  }

  /**
   * Places the mask in front of the face in the rest pose, then attaches it to the head bone, so every animation
   * carries it. It stays hidden until a photo arrives.
   */
  private buildMask(model: THREE.Object3D) {
    const head = model.getObjectByName('head');
    let headMesh: THREE.Object3D | undefined;
    model.traverse(o => { if (/_Head$/.test(o.name) && (o as THREE.Mesh).isMesh) headMesh = o; });
    if (!head || !headMesh) return;

    maskAlpha ??= new THREE.CanvasTexture(faceCanvas());
    this.maskBack.alphaMap = maskAlpha;
    for (const m of [this.maskFront, this.maskBack]) {
      const mesh = new THREE.Mesh(MASK_GEOMETRY, m);
      mesh.castShadow = true;
      this.mask.add(mesh);
    }
    const hb = new THREE.Box3().setFromObject(headMesh);
    const size = (hb.max.x - hb.min.x) * 0.82;
    this.mask.scale.setScalar(size);
    this.mask.position.set((hb.min.x + hb.max.x) / 2, hb.min.y + (hb.max.y - hb.min.y) * 0.45, hb.max.z + size * 0.03);
    this.mask.visible = false;
    this.root.add(this.mask);
    head.attach(this.mask);
  }

  /** Shows a face photo (data URL) on the mask, or hides the mask with null. */
  setMask(dataUrl: string | null) {
    const load = ++this.maskLoad;
    if (!dataUrl) {
      this.mask.visible = false;
      this.maskFront.map?.dispose();
      this.maskFront.map = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (load !== this.maskLoad) return;
      const tex = new THREE.CanvasTexture(faceCanvas(img));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      this.maskFront.map?.dispose();
      this.maskFront.map = tex;
      this.maskFront.needsUpdate = true;
      this.mask.visible = true;
    };
    img.src = dataUrl;
  }

  /** The Power Play boxes they hold overhead, bottom first ("?" until opened). */
  setBoxes(labels: string[], thrown = false) { this.fx.setBoxes(labels, thrown); }
  /** The host's button: the boxes burst and their contents rain down on them as conditions. */
  popBoxes(contents: Condition[]) { this.fx.pop(contents); }
  /** Puts a condition on them, or takes it off with 0. Conditions combine. */
  setCondition(c: Condition, stacks = 1) { this.fx.set(c, stacks); }

  private rats?: Nibblers;
  /** Nibblers: rats at their feet (more with more stacks); 0 sends them scattering. */
  setRats(stacks: number) {
    if (stacks <= 0) { this.rats?.scatter(); return; }
    const scene = this.root.parent;
    if (!scene) return;
    this.rats ??= new Nibblers(scene, this.root, this.height, 'derpconga');
    if (this.rats.count !== tvRatsFor(stacks)) this.rats.set(tvRatsFor(stacks));
  }
  /** The move to the question: Bomble's planes let go of their nukes (they land on the phone). */
  dropBombs() { return this.fx.dropBombs(); }

  setColor(hex: string) {
    for (const m of this.tinted) m.color.set(hex);
    this.label.style.setProperty('--player', hex);
  }

  setName(name: string) { this.label.textContent = name; }
  setOffline(offline: boolean) { this.label.classList.toggle('offline', offline); }
  setReady(ready: boolean) { this.label.classList.toggle('ready', ready); }
  /** In game: this player has locked in an answer (which one stays secret). */
  setAnswered(answered: boolean) { this.label.classList.toggle('answered', answered); }

  update(dt: number) {
    if (this.target) {
      const p = this.root.position;
      const dx = this.target.x - p.x, dz = this.target.z - p.z;
      const dist = Math.hypot(dx, dz);
      const step = this.speed * dt;
      if (dist <= step) {
        p.copy(this.target);
        this.target = undefined;
        this.facing = 0;
        this.play(...(this.arrive as [string, ...string[]]));
      } else {
        p.x += (dx / dist) * step;
        p.z += (dz / dist) * step;
        this.facing = Math.atan2(dx, dz);
      }
    }
    // Turn the short way round towards the heading.
    const r = this.root.rotation;
    const diff = Math.atan2(Math.sin(this.facing - r.y), Math.cos(this.facing - r.y));
    r.y += diff * Math.min(1, dt * TURN_RATE);
    this.mixer.update(dt);
    this.fx.update(dt);
    if (this.rats) {
      // Round the ice only once it reaches down to them (more Freeze stacks); otherwise they're at the legs.
      this.rats.minR = this.fx.frozen && this.fx.iceBottom < this.height * 0.2 ? this.fx.iceRadius : this.height * 0.12;
      this.rats.update(dt);
    }
  }

  dispose() { this.label.remove(); this.pop.parentElement?.remove(); this.mixer.stopAllAction(); this.maskFront.map?.dispose(); this.fx.dispose(); }
}
