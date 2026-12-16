// Nibblers lab (/rats.html, dev only): one player per rat behaviour, side by side, to pick the TV look.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Avatar, IDLE, loadCharacter } from './avatar.ts';
import { Nibblers, RAT_STYLES, tvRatsFor } from './rats.ts';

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

const COLORS = ['#e8553d', '#3d8be8', '#47b04b', '#e8b63d', '#a45de0'];
const SPACE = 2.6;
const gltf = await loadCharacter();
const players = RAT_STYLES.map((s, i) => {
  const a = new Avatar(gltf);
  a.setName(s.name);
  a.setColor(COLORS[i]);
  a.place((i - (RAT_STYLES.length - 1) / 2) * SPACE, 0);
  a.play(IDLE);
  scene.add(a.root);
  const rats = new Nibblers(scene, a.root, a.height, s.style);
  return { a, rats, home: (i - (RAT_STYLES.length - 1) / 2) * SPACE };
});
const h = players[0].a.height;

$('key').replaceChildren(...RAT_STYLES.map(s => {
  const p = document.createElement('p');
  p.className = 'muted';
  p.innerHTML = `<b></b>`;
  p.querySelector('b')!.textContent = s.name;
  p.append(s.blurb);
  return p;
}));

let stacks = 1;
const setStacks = (n: number) => {
  stacks = n;
  for (const p of players) p.rats.set(tvRatsFor(n));
  document.querySelectorAll<HTMLButtonElement>('#stacks button').forEach(b => b.classList.toggle('on', Number(b.dataset.n) === n));
};
$('stacks').replaceChildren(...[1, 2, 3, 4, 5].map(n => {
  const b = document.createElement('button');
  b.dataset.n = String(n);
  b.textContent = `${n} (${tvRatsFor(n)} rats)`;
  b.onclick = () => setStacks(n);
  return b;
}));
setStacks(stacks);

$('walk').onclick = () => players.forEach(p => p.a.walkTo(p.home + (Math.random() - 0.5) * 1.2, 2.2 + Math.random(), 1.8));
let ice = 0;
$('freeze').onclick = () => {
  ice = (ice + 1) % 6; // off, then 1 to 5 stacks
  players.forEach(p => p.a.setCondition('freeze', ice));
  $('freeze').classList.toggle('on', ice > 0);
  $('freeze').textContent = ice ? `Freeze ×${ice}` : 'Freeze';
};
$('home').onclick = () => players.forEach(p => p.a.walkTo(p.home, 0, 1.8));

// Freeze lineup: four players at ×1 to ×4, no rats, doing what players do while a question's up.
const GAME_LIKE = 'Idle + lock-in fiddle (as in a question)';
let animTimer: ReturnType<typeof setInterval> | undefined;
function animate(name: string) {
  clearInterval(animTimer);
  const shown = players.filter(p => p.a.root.visible);
  if (name === GAME_LIKE) {
    shown.forEach(p => p.a.play(IDLE));
    let k = 0;
    animTimer = setInterval(() => { const p = shown[k++ % shown.length]; p.a.play('Use_Item', IDLE); }, 1400);
  } else {
    const again = () => shown.forEach(p => p.a.play(name));
    again();
    const clip = players[0].a.actions.get(name)?.getClip().duration ?? 2;
    animTimer = setInterval(again, (clip + 0.6) * 1000);
  }
}
const animSel = $('anim') as HTMLSelectElement;
animSel.replaceChildren(...[GAME_LIKE, ...players[0].a.actions.keys()].map(n => new Option(n, n)));
animSel.onchange = () => animate(animSel.value);
$('lineup').onclick = () => {
  players.forEach((p, i) => {
    const on = i < 4;
    p.a.root.visible = on;
    p.rats.set(0);
    p.a.setCondition('freeze', 0);
    if (on) { p.a.setName(`Freeze ×${i + 1}`); setTimeout(() => p.a.setCondition('freeze', i + 1), 400); }
  });
  // Free floor to each side, for Freeze ×3's sideways falls: the row's ends are open.
  const shown = players.filter(p => p.a.root.visible);
  shown.forEach((p, i) => { p.a.fx.room = { left: i ? SPACE : Infinity, right: i < shown.length - 1 ? SPACE : Infinity }; });
  animate(animSel.value);
};

// Close: the rats big enough to judge. Game distance: about the TV's read shot for four players.
const look = new THREE.Vector3(), camPos = new THREE.Vector3();
let near = true;
const aim = () => {
  // Fit every player across, whatever the window's shape.
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
  const dist = (SPACE * RAT_STYLES.length + 0.6) / 2 / Math.tan(hfov / 2) * (near ? 1 : 1.35);
  if (near) { camPos.set(0, h * 0.6 + dist * 0.28, dist); look.set(0, h * 0.4, 0.5); }
  else { camPos.set(0, h * 1.2 + dist * 0.18, dist); look.set(0, h * 1.1, 0); }
  $('near').classList.toggle('on', near);
  $('game').classList.toggle('on', !near);
};
$('near').onclick = () => { near = true; aim(); };
$('game').onclick = () => { near = false; aim(); };
aim();
camera.position.copy(camPos);

function resize() {
  const { clientWidth: w, clientHeight: hh } = stage;
  renderer.setSize(w, hh, false);
  labels.setSize(w, hh);
  camera.aspect = w / hh;
  camera.updateProjectionMatrix();
  aim();
}
new ResizeObserver(resize).observe(stage);

const timer = new THREE.Timer();
const eye = look.clone();
renderer.setAnimationLoop(time => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  for (const p of players) {
    p.a.update(dt);
    p.rats.minR = p.a.fx.frozen && p.a.fx.iceBottom < h * 0.2 ? p.a.fx.iceRadius : h * 0.12; // as Avatar does
    p.rats.update(dt);
  }
  camera.position.lerp(camPos, Math.min(1, dt * 3));
  eye.lerp(look, Math.min(1, dt * 3));
  camera.lookAt(eye);
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
// For poking at from the console: the players, and the camera's goal (camPos, look) to frame one up close.
Object.assign(window, { lab: players, labCam: { camPos, look } });
