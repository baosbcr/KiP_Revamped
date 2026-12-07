// FX lab (/fx.html, dev only): a row of characters to try box holding and every condition on, in any mix.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Avatar, IDLE, loadCharacter } from './avatar.ts';
import { CONDITIONS, DROP_CLIMB, type Condition } from './effects.ts';
import { phoneBomble, phoneBombsDrop, phoneQuestionOver } from '../bomble-sounds.ts';

const $ = (id: string) => document.getElementById(id)!;
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const labels = new CSS2DRenderer({ element: $('labels') });

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb8c9);
scene.fog = new THREE.Fog(0x8fb8c9, 18, 40);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b5a45, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 7, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 8, bottom: -6 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 64), new THREE.MeshStandardMaterial({ color: 0xe9dcc3, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const NAMES = ['Ana', 'Bo', 'Cai', 'Dee', 'Eli'];
const COLORS = ['#e8553d', '#3d8be8', '#47b04b', '#e8b63d', '#a45de0'];
const gltf = await loadCharacter();
const avatars = NAMES.map((name, i) => {
  const a = new Avatar(gltf);
  a.setName(name);
  a.setColor(COLORS[i]);
  a.place((i - 2) * 1.9, 0);
  a.play(IDLE);
  scene.add(a.root);
  return a;
});
const h = avatars[0].height;
camera.position.set(0, h * 1.5, 17);
const look = new THREE.Vector3(0, h * 0.95, 0);

function resize() {
  const { clientWidth: w, clientHeight: hh } = stage;
  renderer.setSize(w, hh, false);
  labels.setSize(w, hh);
  camera.aspect = w / hh;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

// ---- controls ----
// Like the game: boxes stack up on a player (their face shows what's inside), then the host's button pops them all
// and the contents rain down. The condition buttons put one on directly, for tuning.
let sel = 0;
let phone = false; // play the selected player's phone sounds too (Bomble's barks, hum and drop whistle)
const boxes: Condition[][] = avatars.map(() => []);
const label = (c: Condition) => (c === 'shak' ? 'BIG SHAK' : c === 'sike' ? 'SIKE!' : c.toUpperCase());
const NOTES: Record<Condition, string> = {
  freeze: 'ice block falls on them, pose stops', gloop: 'green ink from the head down', dizzy: 'float, spin, wobble (+axis per stack)',
  shak: 'Big Shak: vibrates (harder per stack)', sike: 'Sike!: hologram that crashes', bomble: 'dog plane circles overhead, nuke strapped on',
};

const give = (i: number, c: Condition) => { boxes[i].push(c); avatars[i].setBoxes(boxes[i].map(label)); };
function popAll() {
  avatars.forEach((a, i) => { if (boxes[i].length) a.popBoxes(boxes[i]); boxes[i] = []; });
  render();
  setTimeout(render, 900); // once the smoke has done its work
}
function clear(i: number) { boxes[i] = []; avatars[i].setBoxes([]); for (const c of CONDITIONS) avatars[i].setCondition(c, 0); }

// The selected player's phone, when it's on: as many Bomble dogs as they have.
function phoneSync() { phoneBomble(phone ? avatars[sel].fx.conditions.get('bomble') ?? 0 : 0); }
setInterval(phoneSync, 300);

function render() {
  $('who').replaceChildren(...avatars.map((_, i) => btn(NAMES[i], i === sel, () => { sel = i; render(); })));
  avatars.forEach((a, i) => (a.root.children.find(c => (c as any).isCSS2DObject) as any)?.element.classList.toggle('sel', i === sel));
  $('boxes').replaceChildren(
    ...CONDITIONS.map(c => btn(`+ ${label(c)}`, false, () => { give(sel, c); render(); })),
    btn('Host: pop all!', true, popAll),
  );
  const now = avatars[sel].fx.conditions;
  $('conds').replaceChildren(...CONDITIONS.map(c => {
    const k = now.get(c) ?? 0;
    const row = document.createElement('div');
    row.className = 'cond';
    row.innerHTML = `<div><b>${c}</b>${k ? ` ×${k}` : ''}<small>${NOTES[c]}</small></div>`;
    row.append(btn(k ? (k >= 3 ? 'off' : `stack ${k + 1}`) : 'on', !!k, () => {
      avatars[sel].setCondition(c, k >= 3 ? 0 : k + 1); render();
    }));
    return row;
  }));
  $('anims').replaceChildren(...[IDLE, 'Walking_A', 'Cheer', 'Hit_A'].map(n => btn(n, false, () => avatars[sel].play(n, ...(n === IDLE || n === 'Walking_A' ? [] : [IDLE])))));
  $('presets').replaceChildren(
    btn('Deal a round', false, () => {
      const deal: Condition[][] = [['freeze', 'shak'], ['gloop', 'gloop'], ['dizzy'], ['shak', 'shak', 'sike'], ['bomble', 'sike']];
      deal.forEach((cs, i) => { clear(i); cs.forEach(c => give(i, c)); });
      render();
    }),
    btn('Pile-up on Ana', false, () => {
      clear(0); (['freeze', 'gloop', 'shak', 'dizzy', 'bomble'] as Condition[]).forEach(c => give(0, c)); sel = 0; render();
    }),
    btn('Clear all', false, () => { avatars.forEach((_, i) => clear(i)); render(); }),
    btn('Next question: bombs drop', false, () => { avatars.forEach(a => a.dropBombs()); if (phone) { phoneBombsDrop(DROP_CLIMB); setTimeout(phoneQuestionOver, 8000); } }),
    btn(`Hear ${NAMES[sel]}'s phone`, phone, () => { phone = !phone; phoneSync(); render(); }),
  );
}
function btn(text: string, on: boolean, click: () => void) {
  const b = document.createElement('button');
  b.textContent = text;
  b.classList.toggle('on', on);
  b.onclick = click;
  return b;
}
render();

// Click a character to pick it.
const ray = new THREE.Raycaster();
renderer.domElement.addEventListener('pointerdown', e => {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  let best = -1, bestD = Infinity;
  avatars.forEach((a, i) => {
    const d = ray.ray.distanceToPoint(a.root.position.clone().setY(h * 0.5));
    if (d < bestD) { bestD = d; best = i; }
  });
  if (bestD < 0.8) { sel = best; render(); }
});

// For checks from the console.
Object.assign(window, { fxLab: { avatars, boxes, give, popAll, render, camera, look } });

const timer = new THREE.Timer();
renderer.setAnimationLoop(time => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  for (const a of avatars) a.update(dt);
  camera.lookAt(look);
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
