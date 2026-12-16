import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import QRCode from 'qrcode';
import { socket, session } from '../net.ts';
import { Avatar, IDLE, loadCharacter } from './avatar.ts';
import { ArenaStage, STAGE_WIDTH, STAGE_FRONT, WAIT_Z } from './arenas.ts';
import { boxMesh, CONDITIONS, type Condition } from './effects.ts';
import { speak, toggleMute } from './voice.ts';
import {
  ANSWER_MS, ARENAS, BOX_LAND_MS, MIN_PLAYERS, MAX_PLAYERS, THROW_FLIGHT_MS, THROW_GAP_MS, TOUR_EACH_MS, popStartMs, tossMs,
  type Debuff, type GameView, type PublicPlayer, type RoomState, type Throw,
} from '../../shared/protocol.ts';

const SPACING = 1.4;
/**
 * Between players waiting on the landing strip: well apart, so the toss and the tour's close-ups don't crowd (João,
 * 2026-12-16). With more players the row gets longer, so it moves back from the stage to still fit the shot.
 */
const WAIT_SPACING = 3.0;
const waitZ = (n: number) => WAIT_Z - Math.max(0, n * WAIT_SPACING - 9) * 0.45;
/** Into the reveal: the walk takes this long, then the right arena lights up. */
const WALK_S = 1.8;
const LIGHT_DELAY_MS = 2_300;
const COUNT_MS = 1_600;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $('status');
const fmt = (n: number) => Math.round(n).toLocaleString('en');

// ---- scene ----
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
const arenas = new ArenaStage(scene);

function resize() {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h, false);
  labels.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  frame();
}

// ---- avatars ----
const avatars = new Map<string, Avatar>();
const gltf = await loadCharacter();
const charHeight = new Avatar(gltf).height;
const camTarget = new THREE.Vector3(), lookTarget = new THREE.Vector3();

/**
 * What the camera frames: the lobby line-up; a close-up on the players on the landing strip for the box toss; the
 * players and the question while it's read (no trays, so no answers); or the whole stage with the trays.
 */
type Shot = { kind: 'lineup'; n: number } | { kind: 'close'; n: number } | { kind: 'read'; n: number } | { kind: 'arenas' }
  | { kind: 'focus'; id: string };
/** How fast the camera chases its target (per second); quicker for the tour's little pans. */
let camRate = 2;
let shot: Shot = { kind: 'lineup', n: 0 };
// Watched only from here: resize() frames the camera, which needs the character height and shot above.
new ResizeObserver(resize).observe(stage);
function frame() {
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
  if (shot.kind === 'lineup') {
    // Fit the whole row horizontally with a little margin, whatever the screen's aspect ratio.
    const width = Math.max(4, shot.n * SPACING + 1);
    const dist = Math.max(width / 2 / Math.tan(hfov / 2), charHeight * 3.2);
    camTarget.set(0, charHeight * 1.1 + dist * 0.12, dist);
    lookTarget.set(0, charHeight * 0.55, 0);
  } else if (shot.kind === 'close' || shot.kind === 'read') {
    // The players on the landing strip, with room above their heads: for the boxes stacking up, or for the
    // question box, which covers the top of the picture while it's read.
    const read = shot.kind === 'read';
    const width = Math.max(4.5, shot.n * WAIT_SPACING + 1.5) * (read ? 1.15 : 1);
    const dist = Math.max(width / 2 / Math.tan(hfov / 2), charHeight * 4);
    // The read shot keeps the floor round their feet in view too, for the Nibblers' rats.
    camTarget.set(0, charHeight * (read ? 1.6 : 1.1) + dist * 0.18, waitZ(shot.n) + dist);
    lookTarget.set(0, charHeight * (read ? 1.05 : 1.15), waitZ(shot.n));
  } else if (shot.kind === 'focus') {
    // The tour: one player, face and boxes filling most of the picture.
    const a = avatars.get(shot.id);
    if (!a) return;
    const { x, z } = a.root.position;
    const top = Math.max(a.fx.nextBoxY, charHeight * 1.1);
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    // Room above the top box for the name tag, and the feet in at the bottom.
    const span = top + 0.9;
    const dist = Math.max(span / 2 / Math.tan(vfov / 2), charHeight * 1.2 / Math.tan(hfov / 2));
    camTarget.set(x, span * 0.45 + dist * 0.1, z + dist);
    lookTarget.set(x, span * 0.45, z);
  } else {
    // Higher up and tilted down over the 2×2 grid, so every tray reads, with the landing strip at the back. The
    // question box covers the top of the picture.
    const depth = STAGE_FRONT - WAIT_Z;
    const dist = Math.max((STAGE_WIDTH + 1) / 2 / Math.tan(hfov / 2), depth * 1.6);
    camTarget.set(0, dist * 0.78, STAGE_FRONT + dist * 0.5);
    lookTarget.set(0, 0, (STAGE_FRONT + WAIT_Z) / 2 - 0.6);
  }
}

// A mask can arrive before the room:state that creates its avatar (e.g. right after a TV reload).
const pendingMasks = new Map<string, string | null>();
socket.on('room:mask', ({ playerId, dataUrl }) => {
  const a = avatars.get(playerId);
  if (!a) { pendingMasks.set(playerId, dataUrl); return; }
  a.setMask(dataUrl);
  if (dataUrl && a.root.userData.connected && !a.walking) a.play('Cheer', IDLE); // a little "ta-da" for the new face
});

const lineX = (i: number, n: number, spacing = SPACING) => (i - (n - 1) / 2) * spacing;

function syncAvatars(state: RoomState) {
  const seen = new Set<string>();
  state.players.forEach((p, i) => {
    seen.add(p.id);
    let a = avatars.get(p.id);
    if (!a) {
      a = new Avatar(gltf);
      a.place(lineX(i, state.players.length), 0);
      scene.add(a.root);
      avatars.set(p.id, a);
      // A TV reload rebuilds everyone, so start each avatar in the right state.
      if (p.connected) a.play('Jump_Full_Short', 'Cheer', IDLE);
      else a.play('Sit_Floor_Idle');
      a.setOffline(!p.connected);
      a.root.userData.connected = p.connected;
      if (pendingMasks.has(p.id)) { a.setMask(pendingMasks.get(p.id)!); pendingMasks.delete(p.id); }
    }
    a.setName(p.name);
    a.setColor(p.color);
    a.setReady(state.phase === 'lobby' && p.ready);
    if (state.phase === 'lobby' && a.root.userData.ready !== undefined && a.root.userData.ready !== p.ready && p.connected) {
      a.play(p.ready ? 'Cheer' : 'Interact', IDLE); // cheer on lock-in, a little fiddle on unlock
    }
    a.root.userData.ready = p.ready;
    if (a.root.userData.connected !== p.connected) {
      a.root.userData.connected = p.connected;
      a.setOffline(!p.connected);
      if (state.phase === 'lobby') {
        if (p.connected) a.play('Sit_Floor_StandUp', 'Cheer', IDLE);
        else a.play('Sit_Floor_Down', 'Sit_Floor_Idle');
      }
    }
  });
  for (const [id, a] of avatars) if (!seen.has(id)) { scene.remove(a.root); a.dispose(); avatars.delete(id); }
}

// ---- lobby panel ----
const startBtn = $<HTMLButtonElement>('start');
let lastUrl = '';
function renderLobby(state: RoomState) {
  $('code').textContent = state.code;
  if (state.joinUrl !== lastUrl) {
    lastUrl = state.joinUrl;
    $('url').textContent = state.joinUrl.replace(/^https?:\/\//, '');
    QRCode.toCanvas($('qr'), state.joinUrl, { width: 240, margin: 1 }).catch(console.error);
  }
  // Offline players don't hold the game up; everyone connected must be locked in.
  const online = state.players.filter(p => p.connected);
  const waiting = online.filter(p => !p.ready).map(p => p.name);
  $('count').textContent = `${state.players.length} / ${MAX_PLAYERS} players · ${online.length - waiting.length} locked in`;
  startBtn.disabled = starting || online.length < MIN_PLAYERS || waiting.length > 0;
  $('waiting').textContent = online.length < MIN_PLAYERS ? `Need at least ${MIN_PLAYERS} players.`
    : waiting.length ? `Waiting for ${waiting.join(', ')} to lock in.` : 'Everyone is locked in!';
  state.players.forEach((p, i) => avatars.get(p.id)?.walkTo(lineX(i, state.players.length), 0, 0.8));
  shot = { kind: 'lineup', n: state.players.length };
}

let starting = false;
startBtn.onclick = () => {
  starting = true;
  startBtn.disabled = true;
  startBtn.textContent = 'Getting questions…';
  socket.emit('tv:start', r => {
    starting = false;
    startBtn.textContent = 'Start game';
    $('error').textContent = r.ok ? '' : r.error;
    if (!r.ok && current) render(current);
  });
};
$('again').onclick = () => socket.emit('tv:again', r => { $('error').textContent = r.ok ? '' : r.error; });
$('mute').onclick = () => { $('mute').textContent = toggleMute() ? '🔇 Host muted' : '🔊 Host voice on'; };

// ---- game ----
let clockOffset = 0; // server clock minus ours
let answerEndsAt = 0;
/** The step the TV last staged, so it animates transitions and only places things when it reloads mid-game. */
let staged = '';
let lightTimer: ReturnType<typeof setTimeout> | undefined;

/** Players in arena i, in a stable order, so nobody swaps spots between renders. */
function inArena(state: RoomState, g: GameView, i: number) {
  return state.players.filter(p => g.choices?.[p.id] === i);
}

/** Who stands where. Players who didn't answer stay on the waiting line. */
function arenaSpots(state: RoomState, g: GameView) {
  const spots = new Map<string, [number, number]>();
  for (let i = 0; i < ARENAS.length; i++) {
    const group = inArena(state, g, i);
    group.forEach((p, k) => spots.set(p.id, arenas.spot3(i, k, group.length)));
  }
  // Who didn't answer stays where they were on the strip.
  const strip = waitingSpots(state.players);
  for (const p of state.players) if (!spots.has(p.id)) spots.set(p.id, strip.get(p.id)!);
  return spots;
}

/** Tells each player's effects how much free floor they have to each side (for Freeze ×3 falling over). */
function setRoom(spots: Map<string, [number, number]>) {
  const xs = [...spots.values()].map(([x]) => x);
  for (const [id, [x]] of spots) {
    const fx = avatars.get(id)?.fx;
    if (!fx) continue;
    const left = Math.min(Infinity, ...xs.filter(o => o < x - 1e-3).map(o => x - o));
    const right = Math.min(Infinity, ...xs.filter(o => o > x + 1e-3).map(o => o - x));
    fx.room = { left, right };
  }
}

function waitingSpots(players: PublicPlayer[]) {
  const spacing = WAIT_SPACING;
  return new Map(players.map((p, i) => [p.id, [lineX(i, players.length, spacing), waitZ(players.length)] as [number, number]]));
}

function lightUp(state: RoomState, g: GameView, animate: boolean) {
  arenas.light(g.correct!);
  if (!animate) return;
  speak(`The answer is: ${g.answers[g.correct!]}.`);
  for (const p of state.players) {
    const a = avatars.get(p.id);
    const choice = g.choices?.[p.id];
    if (!a || !p.connected) continue;
    if (choice === g.correct) a.play('Jump_Full_Short', 'Cheer', IDLE);
    else if (choice != null) a.play('Hit_B', IDLE);
    else a.play('Interact', IDLE);
  }
}

function renderGame(state: RoomState, g: GameView) {
  clockOffset = g.serverNow - Date.now();
  answerEndsAt = g.answerEndsAt;
  const key = `${g.index}:${g.step}`;
  const reload = firstRender; // the TV page loaded mid-game: place everything, animate nothing
  const fresh = !reload && key !== staged; // a real transition
  if (key !== staged) clearTimeout(lightTimer);
  document.body.dataset.step = g.step;
  const n = state.players.length;

  // boxes: the close-up toss. read and question: the players and the question only; the answers are on the phones,
  // and showing the trays would give the tiles away. Time-up (reveal on): the camera pans out to the trays.
  const before = g.step === 'boxes' || g.step === 'read';
  const answering = before || g.step === 'question';
  if (!(g.step === 'boxes' && toss?.touring)) shot = g.step === 'boxes' ? { kind: 'close', n } : answering ? { kind: 'read', n } : { kind: 'arenas' };
  if (g.step !== 'boxes') camRate = 2;
  arenas.show(!answering);
  $('qnum').textContent = `Question ${g.index + 1} of ${g.total} · ${g.category}`;
  $('qtext').textContent = g.question;
  $('qbox').classList.toggle('done', g.step === 'reveal' || g.step === 'tally');

  for (const p of state.players) avatars.get(p.id)?.setAnswered(g.step === 'question' && g.answered.includes(p.id));

  if (before && key !== staged) {
    // Back on the landing strip for the next question (or there already).
    const spots = waitingSpots(state.players);
    setRoom(spots);
    for (const p of state.players) {
      const a = avatars.get(p.id)!;
      const [x, z] = spots.get(p.id)!;
      if (reload) a.place(x, z); else if (g.step === 'boxes' || !a.walking) a.walkTo(x, z, 1.2);
    }
    arenas.light(null);
  }
  if (g.step === 'boxes' && key !== staged) {
    clearConditions(state);
    if (fresh) startToss(g.throws, waitingSpots(state.players), g.stepStartedAt, g.tour);
  }
  if (g.step === 'read' && key !== staged) {
    endToss();
    wearDebuffs(state, g);
    speak(g.question);
  }
  if (g.step === 'question') {
    if (key !== staged) {
      wearDebuffs(state, g);
      // Bomble: the nukes drop onto their phones as the answers show there.
      if (fresh) for (const p of state.players) if (g.debuffs[p.id]?.bomble) avatars.get(p.id)?.dropBombs();
    }
    // A little fiddle when someone locks in, so the room sees who's still thinking.
    for (const id of g.answered) {
      const a = avatars.get(id);
      if (a && !a.root.userData.answeredQ?.includes(g.index)) {
        a.root.userData.answeredQ = [...(a.root.userData.answeredQ ?? []), g.index];
        if (!reload && !a.walking) a.play('Use_Item', IDLE);
      }
    }
  } else if (key !== staged && (g.step === 'reveal' || (reload && g.step === 'tally'))) {
    arenas.setAnswers(g.answers);
    // Time's up: the ice shatters and everyone's free to walk; the rest wears off.
    for (const p of state.players) avatars.get(p.id)?.fx.shatterIce();
    clearConditions(state);
    const spots = arenaSpots(state, g);
    for (const p of state.players) {
      const a = avatars.get(p.id)!;
      const [x, z] = spots.get(p.id)!;
      if (reload) a.place(x, z); else a.walkTo(x, z, WALK_S);
    }
    if (g.step === 'reveal' && !reload) lightTimer = setTimeout(() => lightUp(state, g, true), LIGHT_DELAY_MS);
    else lightUp(state, g, false);
  }

  if (g.step === 'tally' && fresh) {
    arenas.light(g.correct!);
    for (const p of state.players) avatars.get(p.id)?.showGain(g.gained?.[p.id] ?? 0);
  }
  renderScores(state, g, g.step === 'tally' && fresh);
  staged = key;
}

// ---- the box toss (DESIGN.md, Debuffs: box delivery) ----
// Each box falls in front of its thrower, then they're thrown one after another onto their targets' heads, where
// they stack. When the last has landed, every stack pops at once and the conditions show. The timing comes from the
// server's step clock, so it lines up with the phones.
const LABEL: Record<Debuff, string> = { bomble: 'Bomble', gloop: 'Gloop', freeze: 'Freeze', nibblers: 'Nibblers' };
const isCondition = (d: Debuff): d is Debuff & Condition => (CONDITIONS as string[]).includes(d);
interface Flying { t: Throw; mesh: THREE.Mesh; ground: THREE.Vector3; dropAt: number; throwAt: number; thrown: boolean; landed: boolean }
let toss: {
  start: number; items: Flying[]; held: Map<string, string[]>; popAt: number; popped: boolean;
  tour: string[]; tourAt: number; touring: boolean; // the camera's visit to each player, after the last box lands
} | undefined;

function startToss(throws: Throw[], spots: Map<string, [number, number]>, stepStartedAt: number, tour: string[]) {
  endToss();
  const perOwner = new Map<string, Throw[]>();
  for (const t of throws) perOwner.set(t.from, [...(perOwner.get(t.from) ?? []), t]);
  const items = throws.map((t, i) => {
    const owner = avatars.get(t.from)!;
    const size = owner.fx.boxSize;
    const mine = perOwner.get(t.from)!, k = mine.indexOf(t);
    const [x, z] = spots.get(t.from) ?? [0, WAIT_Z];
    // In front of the owner, side by side when they have several.
    const ground = new THREE.Vector3(x + (k - (mine.length - 1) / 2) * size * 1.15, size / 2, z + 0.75);
    const mesh = boxMesh(LABEL[t.power], size);
    mesh.position.set(ground.x, 9, ground.z);
    mesh.rotation.y = (Math.random() - 0.5) * 0.6;
    scene.add(mesh);
    return { t, mesh, ground, dropAt: 0.15 + Math.random() * 0.5, throwAt: (BOX_LAND_MS + i * THROW_GAP_MS) / 1000, thrown: false, landed: false };
  });
  // The tour goes left to right along the strip.
  const order = [...tour].sort((a, b) => (spots.get(a)?.[0] ?? 0) - (spots.get(b)?.[0] ?? 0));
  toss = {
    start: stepStartedAt, items, held: new Map(), popAt: popStartMs(throws.length, tour.length) / 1000, popped: false,
    tour: order, tourAt: tossMs(throws.length) / 1000, touring: false,
  };
}

function endToss() {
  if (!toss) return;
  for (const f of toss.items) { f.mesh.removeFromParent(); f.mesh.geometry.dispose(); }
  for (const id of toss.held.keys()) if (!toss.popped) avatars.get(id)?.setBoxes([]);
  toss = undefined;
}

function updateToss() {
  if (!toss) return;
  const t = (Date.now() + clockOffset - toss.start) / 1000, fall = 0.55, flight = THROW_FLIGHT_MS / 1000;
  for (const f of toss.items) {
    if (f.landed) continue;
    const from = avatars.get(f.t.from), to = avatars.get(f.t.to);
    if (!from || !to) continue;
    if (t < f.throwAt) {
      // Falling out of the sky, a little bounce, then waiting on the floor.
      const u = Math.min(1, Math.max(0, (t - f.dropAt) / fall));
      const bounce = u >= 1 ? Math.max(0, Math.sin(Math.min(1, (t - f.dropAt - fall) / 0.25) * Math.PI)) * 0.15 : 0;
      f.mesh.position.set(f.ground.x, THREE.MathUtils.lerp(9, f.ground.y, u * u) + bounce, f.ground.z);
      if (!f.thrown && t > f.throwAt - 0.35) { f.thrown = true; from.play('Throw', IDLE); }
      continue;
    }
    // Thrown: an arc onto the top of the target's stack (where it is now: they may still be walking).
    const u = Math.min(1, (t - f.throwAt) / flight);
    const end = to.root.position.clone().setY(to.fx.nextBoxY);
    const start = f.ground.clone().setY(charHeight * 0.7);
    const arc = 1.2 + start.distanceTo(end) * 0.25;
    f.mesh.position.lerpVectors(start, end, u).setY(THREE.MathUtils.lerp(start.y, end.y, u) + 4 * u * (1 - u) * arc);
    f.mesh.rotation.x = u * Math.PI * 2;
    if (u >= 1) {
      f.landed = true;
      f.mesh.removeFromParent();
      const labels = [...(toss.held.get(f.t.to) ?? []), LABEL[f.t.power]];
      toss.held.set(f.t.to, labels);
      to.setBoxes(labels, true);
    }
  }
  // The tour: a quick pan to each player in turn, then back out for the pop.
  const k = Math.floor((t - toss.tourAt) / (TOUR_EACH_MS / 1000));
  if (t >= toss.tourAt && k < toss.tour.length) {
    toss.touring = true;
    camRate = 8;
    if (shot.kind !== 'focus' || shot.id !== toss.tour[k]) shot = { kind: 'focus', id: toss.tour[k] };
    frame(); // every frame: the stack can still be settling
  } else if (toss.touring) {
    toss.touring = false;
    camRate = 3;
    shot = { kind: 'close', n: toss.tour.length };
    frame();
  }
  if (!toss.popped && t >= toss.popAt) {
    // The host's button: every stack pops at once.
    toss.popped = true;
    const contents = new Map<string, Condition[]>();
    for (const f of toss.items) if (isCondition(f.t.power)) contents.set(f.t.to, [...(contents.get(f.t.to) ?? []), f.t.power]);
    for (const id of toss.held.keys()) avatars.get(id)?.popBoxes(contents.get(id) ?? []);
  }
}

// ---- scoreboard (side panel) ----
const shownScore = new Map<string, number>();
let countAnim = 0;
/**
 * Debuffs on the characters (DESIGN.md, Power Plays), from the read step to time-up (the box pop puts them on in
 * the toss). Nibblers puts rats at their feet.
 */
function wearDebuffs(state: RoomState, g: GameView) {
  for (const p of state.players) {
    const a = avatars.get(p.id);
    if (!a) continue;
    const on = g.debuffs[p.id] ?? {};
    a.setCondition('freeze', on.freeze ?? 0);
    a.setCondition('gloop', on.gloop ?? 0);
    a.setCondition('bomble', on.bomble ?? 0);
    a.setRats(on.nibblers ?? 0);
  }
}

function clearConditions(state: RoomState) {
  for (const p of state.players) {
    for (const c of ['freeze', 'gloop', 'bomble'] as const) avatars.get(p.id)?.setCondition(c, 0);
    avatars.get(p.id)?.setRats(0); // the rats scatter
  }
}

function renderScores(state: RoomState, g: GameView, countUp: boolean) {
  const board = $('board');
  // Sorted by the totals before this question's points, so rows don't jump while counting.
  const before = (id: string) => (g.scores[id] ?? 0) - (g.step === 'tally' && countUp ? g.gained?.[id] ?? 0 : 0);
  const order = [...state.players].sort((a, b) => before(b.id) - before(a.id));
  board.replaceChildren(...order.map(p => {
    const li = document.createElement('li');
    li.style.setProperty('--player', p.color);
    li.classList.toggle('offline', !p.connected);
    li.classList.toggle('in', g.step === 'question' && g.answered.includes(p.id));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.name;
    const gain = document.createElement('span');
    gain.className = 'gain';
    const pts = g.gained?.[p.id] ?? 0;
    if (g.step === 'tally' && pts) gain.textContent = `+${fmt(pts)}`;
    const score = document.createElement('span');
    score.className = 'score';
    score.dataset.id = p.id;
    score.textContent = fmt(shownScore.get(p.id) ?? g.scores[p.id] ?? 0);
    li.append(name, gain, score);
    return li;
  }));

  if (!countUp) {
    cancelAnimationFrame(countAnim);
    for (const p of state.players) shownScore.set(p.id, g.scores[p.id] ?? 0);
    for (const el of board.querySelectorAll<HTMLElement>('.score')) el.textContent = fmt(g.scores[el.dataset.id!] ?? 0);
    return;
  }
  // The one combined tally: every counter runs at once, then the board re-sorts.
  const from = new Map(state.players.map(p => [p.id, before(p.id)]));
  const t0 = performance.now();
  cancelAnimationFrame(countAnim);
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / COUNT_MS);
    const ease = 1 - (1 - k) ** 3;
    for (const el of board.querySelectorAll<HTMLElement>('.score')) {
      const id = el.dataset.id!;
      const v = from.get(id)! + ((g.scores[id] ?? 0) - from.get(id)!) * ease;
      shownScore.set(id, v);
      el.textContent = fmt(v);
    }
    if (k < 1) countAnim = requestAnimationFrame(step);
    else renderScores(state, g, false); // settle, and re-sort by the new totals
  };
  countAnim = requestAnimationFrame(step);
}

// ---- final standings ----
function renderOver(state: RoomState, g: GameView) {
  arenas.show(false);
  const ranked = [...state.players].sort((a, b) => (g.scores[b.id] ?? 0) - (g.scores[a.id] ?? 0));
  if (staged !== 'over') {
    const reload = staged === '';
    clearTimeout(lightTimer);
    // A podium line: the winner steps forward in the middle, the rest fan out by rank.
    const n = ranked.length;
    ranked.forEach((p, r) => {
      const a = avatars.get(p.id)!;
      const slot = r === 0 ? 0 : (r % 2 ? -1 : 1) * Math.ceil(r / 2);
      const x = slot * SPACING, z = r === 0 ? 0.9 : 0;
      const top = (g.scores[p.id] ?? 0) === (g.scores[ranked[0].id] ?? 0);
      const last = r === n - 1 && n > 2 && !top;
      const end = top ? ['Cheer', 'Jump_Full_Short', 'Cheer', IDLE] : last ? ['Sit_Floor_Down', 'Sit_Floor_Idle'] : ['Interact', IDLE];
      if (reload) { a.place(x, z); a.play(...(end as [string, ...string[]])); } else a.walkTo(x, z, 1.6, ...end);
      a.setAnswered(false);
    });
    speak(`${ranked[0].name} wins!`);
    shot = { kind: 'lineup', n: Math.max(5, n + 1) };
    staged = 'over';
  }
  const board = $('final');
  board.replaceChildren(...ranked.map(p => {
    const li = document.createElement('li');
    li.style.setProperty('--player', p.color);
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.name;
    const score = document.createElement('span');
    score.className = 'score';
    score.textContent = fmt(g.scores[p.id] ?? 0);
    li.append(name, score);
    return li;
  }));
  $('winner').textContent = `${ranked[0].name} wins!`;
}

// ---- render ----
let current: RoomState | undefined;
let firstRender = true;
function render(state: RoomState) {
  current = state;
  document.body.dataset.phase = state.phase;
  syncAvatars(state);
  if (state.phase === 'lobby') {
    if (staged !== '') {
      // Back from the final standings: everyone stands up and lines up again.
      staged = '';
      arenas.show(false);
      for (const a of avatars.values()) a.setAnswered(false);
      endToss();
      clearConditions(state);
    }
    renderLobby(state);
  } else if (state.phase === 'over' && state.game) { endToss(); clearConditions(state); renderOver(state, state.game); }
  else if (state.game) renderGame(state, state.game);
  firstRender = false;
  frame();
}

// ---- connection ----
socket.on('room:state', render);
socket.on('disconnect', () => { status.textContent = 'Lost the server, reconnecting…'; });
function hello() {
  status.textContent = '';
  const saved = session.get<{ code: string; tvToken: string }>('kip.tv');
  const create = () => socket.emit('tv:create', r => {
    if (r.ok) session.set('kip.tv', { code: r.code, tvToken: r.tvToken });
    else status.textContent = r.error;
  });
  if (saved) socket.emit('tv:resume', saved, r => { if (!r.ok) create(); });
  else create();
}
socket.on('connect', hello);
if (socket.connected) hello();

// ---- loop ----
frame();
camera.position.copy(camTarget);
const look = lookTarget.clone();
const timer = new THREE.Timer();
const bar = $('qtimer');
renderer.setAnimationLoop(time => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  updateToss();
  for (const a of avatars.values()) a.update(dt);
  arenas.update();
  camera.position.lerp(camTarget, Math.min(1, dt * camRate));
  look.lerp(lookTarget, Math.min(1, dt * camRate));
  camera.lookAt(look);
  // The fog starts past whatever we're looking at, so a far-back shot (many players) doesn't sink into it.
  const seen = camera.position.distanceTo(look);
  (scene.fog as THREE.Fog).near = Math.max(18, seen + 6);
  (scene.fog as THREE.Fog).far = Math.max(40, seen + 28);
  // The timer runs on the server's clock, the same one the phones use.
  const left = current?.game?.step === 'question' ? Math.max(0, answerEndsAt - (Date.now() + clockOffset)) : 0;
  bar.style.transform = `scaleX(${left / ANSWER_MS})`;
  renderer.render(scene, camera);
  labels.render(scene, camera);
});

// For poking at from the console in dev (camera checks): window.__tv.
if (location.hostname === 'localhost') (window as unknown as { __tv: unknown }).__tv = { camera, avatars, get shot() { return shot; } };
