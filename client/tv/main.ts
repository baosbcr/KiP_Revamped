/// <reference types="vite/client" />
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import QRCode from 'qrcode';
import { socket, session } from '../net.ts';
import { Avatar, IDLE, loadCharacter } from './avatar.ts';
import { ArenaStage, ARENA_W, ARENA_Z, GRID_BACK, STAGE_WIDTH, STAGE_FRONT, WAIT_Z } from './arenas.ts';
import { airObstacles, boxMesh, CONDITIONS, type Condition } from './effects.ts';
import { speak, toggleMute } from './voice.ts';
import { AlarmClock, CLOCK_H, CLOCK_W, type ClockLook } from './clock.ts';
import { audioState, clunk, flip } from './sfx.ts';
import { drawReadout, readoutSize } from './halogen.ts';
import { DISCO_RADIUS, DiscoBall } from './disco.ts';
import {
  ANSWER_MS, ARENAS, BOX_LAND_MS, MIN_PLAYERS, tallyOrder, MAX_PLAYERS, THROW_FLIGHT_MS, THROW_GAP_MS, TOUR_EACH_MS,
  TALLY_T, groupsOf, turnPlan, flies, popStartMs, tossMs, turnMs, type Gain, type GameView, type Power, type PublicPlayer, type RoomState, type Throw,
} from '../../shared/protocol.ts';

const SPACING = 1.4;
/**
 * Between players waiting on the landing strip: well apart, so the toss and the tour's close-ups don't crowd (João,
 * 2026-12-16). With more players the row gets longer, so it moves back from the stage to still fit the shot.
 */
const WAIT_SPACING = 3.0;
const waitZ = (n: number) => WAIT_Z - Math.max(0, n * WAIT_SPACING - 9) * 0.45;
/** Into the reveal: the walk takes this long, then the right arena lights up. */
const WALK_S = 3.0;
const LIGHT_DELAY_MS = 3_300;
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
  | { kind: 'focus'; id: string } | { kind: 'zoom'; id: string };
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
  } else if (shot.kind === 'close') {
    // The players on the landing strip, with room above their heads for the boxes stacking up.
    const width = Math.max(4.5, shot.n * WAIT_SPACING + 1.5);
    const dist = Math.max(width / 2 / Math.tan(hfov / 2), charHeight * 4);
    camTarget.set(0, charHeight * 1.1 + dist * 0.18, waitZ(shot.n) + dist);
    lookTarget.set(0, charHeight * 1.15, waitZ(shot.n));
  } else if (shot.kind === 'read') {
    // Answering: framed like the toss (João, 2026-12-16: "this here is fine"), with plenty of floor in front of them;
    // the trays are far enough in front to stay below the picture.
    const width = Math.max(4.5, shot.n * WAIT_SPACING + 1.5);
    const dist = Math.max(width / 2 / Math.tan(hfov / 2), charHeight * 4);
    camTarget.set(0, charHeight * 1.1 + dist * 0.18, waitZ(shot.n) + dist);
    lookTarget.set(0, charHeight * 1.15, waitZ(shot.n));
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
  } else if (shot.kind === 'zoom') {
    // The tally's move in on a player: the same angle as the shot over the trays, just closer along the same line
    // (João, 2026-12-16), looking at their middle so the clocks over the head show too.
    const a = avatars.get(shot.id);
    if (!a) return;
    arenasView(hfov);
    _dir.copy(camTarget).sub(lookTarget);
    lookTarget.set(a.root.position.x, charHeight * 0.95, a.root.position.z);
    camTarget.copy(lookTarget).addScaledVector(_dir, ZOOM_IN);
  } else arenasView(hfov);
}

const _dir = new THREE.Vector3();
/** How close the tally's zoom gets: this fraction of the trays shot's distance. */
const ZOOM_IN = 0.62;
/**
 * Over the 2×2 grid, with the landing strip at the back. Lowered (João, 2026-12-16: closer to the ground), then raised
 * a tad, still high enough that the back trays show over the front row. The question box covers the top.
 */
function arenasView(hfov: number) {
  // Just the grid: the landing strip is far behind now, out of this shot.
  const depth = STAGE_FRONT - GRID_BACK;
  const dist = Math.max((STAGE_WIDTH + 1) / 2 / Math.tan(hfov / 2), depth * 1.5);
  camTarget.set(0, dist * 0.6, STAGE_FRONT + dist * 0.72);
  lookTarget.set(0, charHeight * 0.4, (STAGE_FRONT + GRID_BACK) / 2 - 0.4);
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
    const at = arenas.spots(i, group.map(p => p.id));
    group.forEach((p, k) => spots.set(p.id, at[k]));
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
  const answering = g.step === 'boxes' || g.step === 'read' || g.step === 'question';
  if (!(g.step === 'boxes' && toss?.touring)) shot = g.step === 'boxes' ? { kind: 'close', n } : answering ? { kind: 'read', n } : { kind: 'arenas' };
  if (g.step !== 'boxes') camRate = 2;
  // The trays are there from the read on, out of the picture below it while answering (João, 2026-12-16): the camera
  // moves to show them at time-up. Their prints stay blank until then, so the answers are only on the phones.
  arenas.show(g.step !== 'boxes'); // the box toss is somewhere else (DESIGN.md: separate places)
  if (answering && arenas.printed !== g.index) { arenas.setAnswers([]); arenas.printed = g.index; }
  $('qnum').textContent = `Question ${g.index + 1} of ${g.total} · ${g.category}`;
  $('qtext').textContent = g.question;
  $('qbox').classList.toggle('done', g.step === 'reveal' || g.step === 'tally');

  for (const p of state.players) avatars.get(p.id)?.setAnswered(g.step === 'question' && g.answered.includes(p.id));

  if (answering && key !== staged) {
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

  if (g.step === 'tally' && fresh) arenas.light(g.correct!);
  renderScores(state, g, g.step === 'tally' && fresh && !reload);
  staged = key;
}

// ---- the box toss (DESIGN.md, Debuffs: box delivery) ----
// Each box falls in front of its thrower, then they're thrown one after another onto their targets' heads, where
// they stack. When the last has landed, every stack pops at once and the conditions show. The timing comes from the
// server's step clock, so it lines up with the phones.
const LABEL: Record<Power, string> = {
  bomble: 'Bomble', gloop: 'Gloop', freeze: 'Freeze', nibblers: 'Nibblers', double: 'Double Trouble',
  doubler: 'Doubler', fifty: '50/50', bet: 'Bet', party: 'Points Party',
};
const isCondition = (d: string): d is Condition => (CONDITIONS as string[]).includes(d);
/**
 * A box. Debuffs fly onto the target's head; a buff for yourself stays at your feet and pops with the rest (DESIGN.md
 * has players standing on them, later); a Points Party box flies up and opens into a disco ball.
 */
interface Flying { t: Throw; mesh: THREE.Mesh; ground: THREE.Vector3; dropAt: number; throwAt: number; thrown: boolean; landed: boolean }
let toss: {
  start: number; items: Flying[]; held: Map<string, string[]>; popAt: number; popped: boolean;
  tour: string[]; tourAt: number; touring: boolean; // the camera's visit to each player, after the last box lands
} | undefined;

function startToss(throws: Throw[], spots: Map<string, [number, number]>, stepStartedAt: number, tour: string[]) {
  endToss();
  const perOwner = new Map<string, Throw[]>();
  for (const t of throws) perOwner.set(t.from, [...(perOwner.get(t.from) ?? []), t]);
  let slot = 0;
  const items = throws.map(t => {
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
    const throwAt = flies(t) ? (BOX_LAND_MS + slot++ * THROW_GAP_MS) / 1000 : Infinity;
    return { t, mesh, ground, dropAt: 0.15 + Math.random() * 0.5, throwAt, thrown: false, landed: false };
  });
  // The tour goes left to right along the strip.
  const order = [...tour].sort((a, b) => (spots.get(a)?.[0] ?? 0) - (spots.get(b)?.[0] ?? 0));
  toss = {
    start: stepStartedAt, items, held: new Map(), popAt: popStartMs(throws, tour.length) / 1000, popped: false,
    tour: order, tourAt: tossMs(throws) / 1000, touring: false,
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
      if (toss.popped && f.throwAt === Infinity) {
        // A buff at the feet pops with the stacks: it bursts in its own cloud and is gone inside it (João, 2026-12-16).
        // A Points Party's disco ball comes out of it.
        if (!f.thrown) {
          f.thrown = true;
          avatars.get(f.t.from)?.fx.boxCloud(f.mesh.getWorldPosition(new THREE.Vector3()));
          if (f.t.power === 'party') addDisco(f.t.from, 0, f.mesh.position);
        }
        const k = clamp01((t - toss.popAt) / 0.3);
        f.mesh.scale.setScalar(Math.max(0.001, 1 + 0.25 * Math.sin(k * Math.PI)));
        if (k >= 1) { f.landed = true; f.mesh.removeFromParent(); }
        continue;
      }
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
    for (const f of toss.items) {
      for (const d of f.t.inside ?? [f.t.power]) if (isCondition(d)) contents.set(f.t.to, [...(contents.get(f.t.to) ?? []), d]);
    }
    for (const id of toss.held.keys()) avatars.get(id)?.popBoxes(contents.get(id) ?? []);
  }
}

// ---- Points Party disco balls ----
// One per party (João, 2026-12-16): its box opens into a ball hovering beside the player who threw it. When the power
// plays are over they're winched straight up out of the picture (the camera stays put); for the tally they come back
// down over the middle of the trays with flashing lights. Gone at the next question.
const discos: { ball: DiscoBall; born: number; owner: string; at: THREE.Vector3; from?: THREE.Vector3 }[] = [];
let discoIndex = -1;
/** 'hover': beside their owners (the box toss); 'up': winched up out of the picture; 'tally': down over the trays. */
let discoMode: 'hover' | 'up' | 'tally' = 'hover';
let discoModeAt = 0;
const DISCO_SIZE = 0.6, DISCO_UP_S = 1.6, DISCO_DROP_S = 1.6, DISCO_SKY = 14;
/** Beside the owner's head, a little to the side (the k-th of their balls further out). */
function hoverSpot(owner: string, k: number) {
  const a = avatars.get(owner);
  const p = a ? a.root.position : new THREE.Vector3(0, 0, WAIT_Z);
  return new THREE.Vector3(p.x + 0.85 + k * 0.6, charHeight + 0.75, p.z + 0.2);
}
/** Over the middle of the trays, in a row. */
function traySpot(i: number, n: number) {
  return new THREE.Vector3((i - (n - 1) / 2) * 1.6, charHeight + 4.6, ARENA_Z); // clear of the clocks over the heads
}
/** A ball for `owner`; `from`: where it comes out (its box at their feet), rising to hover beside them. */
function addDisco(owner: string, bornAgo = 0, from?: THREE.Vector3) {
  const ball = new DiscoBall();
  scene.add(ball.root);
  const k = discos.filter(d => d.owner === owner).length;
  discos.push({ ball, born: performance.now() - bornAgo, owner, at: hoverSpot(owner, k), from: from?.clone() });
}
/** Outside the toss: a ball for each of the question's parties (none between questions), where the step has them. */
function syncDiscos(g: GameView | undefined) {
  if (!g || g.index !== discoIndex) { for (const d of discos.splice(0)) d.ball.dispose(); discoIndex = g?.index ?? -1; }
  if (!g) return;
  const mode = g.step === 'boxes' ? 'hover' : g.step === 'tally' ? 'tally' : 'up';
  let late = false;
  if (g.step !== 'boxes') {
    // Joining late (a reload): already up, no winching to see.
    for (const t of g.throws.filter(t => t.power === 'party').slice(discos.length)) { addDisco(t.from, 5000); late = true; }
  }
  if (mode !== discoMode) {
    discoMode = mode;
    discoModeAt = performance.now() - (late && mode === 'up' ? 1e6 : 0);
  }
}
function updateDiscos(dt: number) {
  const now = performance.now(), k = (now - discoModeAt) / 1000;
  airObstacles.length = 0; // the dog planes swerve round the balls that are out
  discos.forEach((d, i) => {
    const { ball } = d;
    if (discoMode === 'hover') {
      // Bobbing beside their owner.
      d.at.copy(hoverSpot(d.owner, discos.filter(o => o.owner === d.owner).indexOf(d)));
      ball.root.position.copy(d.at).setY(d.at.y + Math.sin(now / 400 + i) * 0.06);
      // Floating up out of its box to beside their head.
      const rise = clamp01((now - d.born) / 700);
      if (d.from && rise < 1) ball.root.position.lerpVectors(d.from, ball.root.position, 1 - (1 - rise) ** 3);
      ball.root.visible = true;
      ball.lights(undefined, scene);
    } else if (discoMode === 'up') {
      // Winched up on the wire, slow to start, out of the top of the picture.
      const u = clamp01(k / DISCO_UP_S);
      ball.root.position.copy(d.at).setY(d.at.y + u * u * DISCO_SKY);
      ball.root.visible = u < 1;
      ball.lights(undefined, scene);
    } else {
      // Lowered in over the trays, with a little bounce, and the party lights on.
      const u = clamp01(k / DISCO_DROP_S), spot = traySpot(i, discos.length);
      ball.root.position.copy(spot).setY(spot.y + (1 - u) ** 3 * DISCO_SKY - Math.sin(u * Math.PI) * 0.25 * u);
      ball.root.visible = true;
      ball.lights(k, scene, new THREE.Vector3(spot.x, 0, spot.z));
    }
    ball.update(dt, (now - d.born) / 1000, DISCO_SIZE);
    if (ball.root.visible) airObstacles.push({ pos: ball.root.position, r: DISCO_RADIUS * DISCO_SIZE });
  });
}

/** Where the camera would be for a shot. */
function shotView(s: Shot) {
  const keep = shot, c = camTarget.clone(), l = lookTarget.clone();
  shot = s;
  frame();
  const out = { pos: camTarget.clone(), look: lookTarget.clone() };
  shot = keep;
  camTarget.copy(c);
  lookTarget.copy(l);
  return out;
}
const _cam = new THREE.PerspectiveCamera();
/** A point at (ndcX, ndcY) in the picture of a shot, `depth` of the way from the camera to what it looks at. */
function inPicture(view: { pos: THREE.Vector3; look: THREE.Vector3 }, ndcX: number, ndcY: number, depth: number) {
  _cam.copy(camera);
  _cam.position.copy(view.pos);
  _cam.lookAt(view.look);
  _cam.updateMatrixWorld();
  const ray = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(_cam).sub(view.pos).normalize();
  const f = view.look.clone().sub(view.pos), d = f.length() * depth;
  return view.pos.clone().addScaledVector(ray, d / ray.dot(f.normalize()));
}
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

// ---- the score strip and the tally (DESIGN.md: score readouts, one combined tally) ----
// Totals in halogen seven-segment readouts along the bottom of the stage, one unit per player with their name, in a
// fixed order (no re-sorting). The tally (João, 2026-12-16): one player at a time, highest points first, the camera
// pans to them and each part of their points counts up from zero in its own clock over their head (a flip per step);
// the clocks merge into one, which stays there. Once everyone's done the camera pulls back out and every clock drops
// into its score at once, and the totals count.
const READOUT_CELLS = 5;
/** A clock pops in for POP_S, then counts up for COUNT_S (the rest of a turn's timing: turnPlan, shared). */
const POP_S = 0.2, COUNT_S = 0.55, MERGE_S = TALLY_T.merge;
/** After the last turn: back out, everyone's clock drops, the totals count. */
const OUT_S = 0.8, DROP_S = 0.8, SUM_S = 1.0;
/** Bottom of the clocks: a little over the name tag. */
const CLOCK_Y = () => charHeight + 0.32 + CLOCK_H / 2;
/** What each strip readout shows right now (it counts during the tally). */
const shownScore = new Map<string, number>();
const chips = new Map<string, { li: HTMLLIElement; canvas: HTMLCanvasElement; text: string }>();
interface Turn {
  id: string;
  /**
   * Their points, in groups of clocks (turnPlan): place and speed, then all their buffs. `joint`: the buffs merge into
   * this one (their total) before it joins place + speed.
   */
  groups: { clocks: { value: number; clock: AlarmClock }[]; joint?: AlarmClock; value: number }[];
  plan: ReturnType<typeof turnPlan>;
  /** When their turn starts in the tally, and how long it is (s). */
  start: number;
  len: number;
  /** The running points clock: place and speed collapse into it, then each group merges in. */
  total: AlarmClock;
  points: number;
  from: number;
  to: number;
}
/** `at`: dev only, freezes the tally at that many seconds (window.__tv.tallyAt), and keeps it through state changes. */
let tally: { startedAt: number; turns: Turn[]; at?: number; merged: Set<string>; dropped: boolean } | undefined;
let lastFlip = 0;
const flipOnce = () => { const now = performance.now(); if (now - lastFlip > 28) { lastFlip = now; flip(); } };

function drawChip(id: string) {
  const chip = chips.get(id);
  if (!chip) return;
  const text = String(Math.round(shownScore.get(id) ?? 0));
  if (text === chip.text) return;
  chip.text = text;
  drawReadout(chip.canvas, text, Math.max(READOUT_CELLS, text.length));
}

function renderScores(state: RoomState, g: GameView, tallyStarts: boolean) {
  const strip = $('strip');
  const ids = state.players.map(p => p.id);
  if ([...chips.keys()].join() !== ids.join()) {
    chips.clear();
    strip.replaceChildren(...state.players.map(p => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      const canvas = document.createElement('canvas');
      const { w, h } = readoutSize(READOUT_CELLS, 48);
      Object.assign(canvas, { width: w, height: h });
      li.append(name, canvas);
      chips.set(p.id, { li, canvas, text: '' });
      return li;
    }));
  }
  for (const p of state.players) {
    const { li } = chips.get(p.id)!;
    li.style.setProperty('--player', p.color);
    li.querySelector('.name')!.textContent = p.name;
    li.classList.toggle('offline', !p.connected);
    li.classList.toggle('in', g.step === 'question' && g.answered.includes(p.id));
  }
  if (tallyStarts && tally?.at === undefined) startTally(state, g);
  else if (!(g.step === 'tally' && tally) && tally?.at === undefined) {
    // Outside a running tally the readouts just show the totals.
    endTally();
    for (const id of ids) shownScore.set(id, g.scores[id] ?? 0);
  }
  for (const id of ids) drawChip(id);
}

function startTally(state: RoomState, g: GameView) {
  endTally();
  const ids = state.players.map(p => p.id), parts = g.parts ?? {};
  for (const id of ids) shownScore.set(id, (g.scores[id] ?? 0) - (g.gained?.[id] ?? 0));
  const nameOf = (id: string) => state.players.find(p => p.id === id)?.name ?? '?';
  let start = 0;
  tally = {
    startedAt: g.stepStartedAt, merged: new Set(), dropped: false,
    turns: tallyOrder(parts, ids).map(id => {
      const p: Gain = parts[id];
      // Place (absolute) in white and speed (relative) in black always show, even at 0; then the buffs.
      const clock = (caption: string, look: ClockLook) => { const c = new AlarmClock(caption, look); scene.add(c.root); return c; };
      const group = (clocks: { value: number; clock: AlarmClock }[], joint?: AlarmClock) =>
        ({ clocks, joint, value: clocks.reduce((a, c) => a + c.value, 0) });
      const groups: Turn['groups'] = [group([{ value: p.rank, clock: clock('place', 'white') }, { value: p.speed, clock: clock('speed', 'black') }])];
      // Then every buff, one clock each (a lilac one per party), merging into a buff total before joining place + speed.
      const buffs = [
        ...(p.doubler !== undefined ? [{ value: p.doubler, clock: clock('doubler', 'gold') }] : []),
        ...(p.party ?? []).map(v => ({ value: v, clock: clock('party', 'violet') })),
        ...(p.bet !== undefined ? [{ value: p.bet, clock: clock(`bet ${p.betOn === id ? 'self' : nameOf(p.betOn ?? '')}`, 'green') }] : []),
      ];
      if (buffs.length) groups.push(group(buffs, buffs.length > 1 ? clock('buffs', 'cream') : undefined));
      const plan = turnPlan(groupsOf(p)), len = plan.len;
      const turn: Turn = {
        id, points: p.total, from: (g.scores[id] ?? 0) - p.total, to: g.scores[id] ?? 0,
        groups, plan, total: clock('points', 'cream'), start, len,
      };
      start += len;
      return turn;
    }),
  };
}

function endTally() {
  for (const turn of tally?.turns ?? []) {
    for (const gr of turn.groups) { for (const c of gr.clocks) c.clock.dispose(); gr.joint?.dispose(); }
    turn.total.dispose();
  }
  tally = undefined;
}

const _ndc = new THREE.Vector3(), _a = new THREE.Vector3();
/**
 * Popping into existence like a bubble (João, 2026-12-16): it swells out of nothing past full size, then wobbles like
 * jelly, wide-and-short then tall-and-thin, settling. k: seconds since the pop. Returns x and y scales.
 */
const BUBBLE_S = 0.55;
function bubble(k: number): [number, number] {
  if (k <= 0) return [0.001, 0.001];
  const grow = Math.min(1, k / 0.12), s = grow < 1 ? 1.12 * grow * grow * (3 - 2 * grow) : 1 + 0.12 * Math.exp(-(k - 0.12) * 9);
  const w = k >= BUBBLE_S ? 0 : 0.22 * Math.exp(-k * 7) * Math.sin(k * 34);
  return [s * (1 + w), s * (1 - w)];
}
const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
/** Counting up from zero a flip at a time: about 14 steps, in tens. */
const counted = (value: number, k: number) => Math.round((value * Math.floor(clamp01(k) * 14)) / 14 / 10) * 10;

/** The tally, each frame (see above). */
function updateTally() {
  if (!tally) return;
  const t = tally.at ?? (Date.now() + clockOffset - tally.startedAt) / 1000;
  const turns = tally.turns, end = turns.reduce((a, x) => a + x.len, 0);
  // The camera: on whoever's turn it is, then back out over the trays.
  const now = turns.find(x => t >= x.start && t < x.start + x.len);
  if (now && t < end) {
    camRate = 4;
    // No move when they're already well in the picture: on the same tray as whoever the camera is on, or the one
    // behind it (João, 2026-12-16). Not one in front: that's closer to the camera and can be cut off.
    const on = shot.kind === 'zoom' ? avatars.get(shot.id)?.root.position : undefined;
    const next = avatars.get(now.id)?.root.position;
    const inShot = !!on && !!next && Math.abs(next.x - on.x) < ARENA_W / 2 + 0.3 && next.z < on.z + 0.6;
    if (!inShot && (shot.kind !== 'zoom' || shot.id !== now.id)) shot = { kind: 'zoom', id: now.id };
    frame();
  } else if (shot.kind !== 'arenas') {
    camRate = 2.5;
    shot = { kind: 'arenas' };
    frame();
  }
  const stageRect = stage.getBoundingClientRect();
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  // Players side by side on one tray would bump clocks: stack the crowded ones in rows, left to right.
  const lift = new Map<string, number>(), placed: { x: number; z: number; row: number }[] = [];
  for (const turn of [...turns].sort((p, q) => (avatars.get(p.id)?.root.position.x ?? 0) - (avatars.get(q.id)?.root.position.x ?? 0))) {
    const at = avatars.get(turn.id)?.root.position;
    if (!at) continue;
    let row = 0;
    while (placed.some(o => o.row === row && Math.abs(o.x - at.x) < CLOCK_W * 1.08 && Math.abs(o.z - at.z) < 1.5)) row++;
    placed.push({ x: at.x, z: at.z, row });
    lift.set(turn.id, row * (CLOCK_H + 0.12));
  }
  const drop = t - end - OUT_S;
  turns.forEach(turn => {
    const a = avatars.get(turn.id), chip = chips.get(turn.id);
    if (!a || !chip) return;
    const u = t - turn.start, base = CLOCK_Y() + (lift.get(turn.id) ?? 0);
    _a.copy(a.root.position).setY(base);
    const all = [...turn.groups.flatMap(gr => [...gr.clocks.map(c => c.clock), ...(gr.joint ? [gr.joint] : [])]), turn.total];
    for (const c of all) { c.root.visible = false; c.root.quaternion.copy(camera.quaternion); }
    if (u < TALLY_T.popAt) return; // not their turn yet
    const { plan } = turn, mergeAt = plan.merge[plan.merge.length - 1];
    if (u < mergeAt + MERGE_S) {
      const lv = (level: number) => base + level * (CLOCK_H + 0.1);
      const show = (c: AlarmClock, level: number, popAt: number) => {
        c.root.visible = true;
        const [sx, sy] = bubble(u - popAt);
        c.root.scale.set(sx, sy, Math.min(sx, sy));
        c.root.position.copy(_a).setY(lv(level));
      };
      const sinkOf = (at: number) => easeInOut(clamp01((u - at) / MERGE_S));
      // The running points clock, at the bottom once place and speed have collapsed into it.
      let running: number | undefined, runningAt = 0;
      turn.groups.forEach((gr, i) => {
        const done = plan.merge[i] + MERGE_S;
        if (u >= done) {
          running = (running ?? 0) + gr.value;
          runningAt = done;
          if (!tally!.merged.has(`${turn.id}:${i}`)) { tally!.merged.add(`${turn.id}:${i}`); if (tally!.at === undefined) clunk(); }
        }
      });
      if (running !== undefined) {
        show(turn.total, 0, runningAt - 0.12);
        turn.total.red(running < 0);
        turn.total.set(running);
      }
      turn.groups.forEach((gr, i) => {
        const done = plan.merge[i] + MERGE_S;
        if (u >= done) return;
        // Place and speed sit at levels 0 and 1 and collapse together; a buff group stacks from level 1 up, collapses
        // to level 1 (several parties into one), then sinks onto the points clock.
        const first = i === 0 ? 0 : 1;
        const collapsed = gr.joint !== undefined && u >= plan.collapse[i] + MERGE_S;
        const groupSink = sinkOf(plan.collapse[i]), mergeSink = i === 0 ? 0 : sinkOf(plan.merge[i]);
        if (collapsed) {
          show(gr.joint!, first * (1 - mergeSink), plan.collapse[i] + MERGE_S - 0.12);
          gr.joint!.red(gr.value < 0);
          gr.joint!.set(gr.value);
          return;
        }
        gr.clocks.forEach((c, j) => {
          const popAt = plan.pops[i][j];
          if (u < popAt) return;
          const level = first + j * (1 - (i === 0 || gr.joint ? groupSink : 0));
          show(c.clock, i === 0 ? level : level - first * mergeSink, popAt);
          c.clock.red(false);
          if (c.clock.set(counted(c.value, (u - popAt - POP_S) / COUNT_S))) flipOnce();
        });
      });
      return;
    }
    // Merged into one: the question's points, staying over the head until everyone's done.
    const { total } = turn;
    if (drop < 0) {
      total.root.visible = true;
      total.red(turn.points < 0);
      total.root.position.copy(_a);
      const b = (u - mergeAt - MERGE_S) / 0.6; // a penalty blinks twice
      total.set(turn.points, turn.points < 0 && b > 0 && b < 1 && Math.floor(b * 4) % 2 === 0);
      // The merged clock wobbles in too.
      const [sx, sy] = bubble(u - mergeAt - MERGE_S + 0.12);
      total.root.scale.set(sx, sy, Math.min(sx, sy));
    } else if (drop < DROP_S) {
      // Down into the score, moving evenly across the screen and shrinking to the readout's size, while coming forward
      // to just in front of the camera (so nothing hides it).
      const k = easeInOut(drop / DROP_S);
      const r = chip.canvas.getBoundingClientRect();
      const d0 = _a.distanceTo(camera.position), d1 = 3, d = THREE.MathUtils.lerp(d0, d1, k);
      const worldPerPx = (dist: number) => (2 * dist * Math.tan(vfov / 2)) / stageRect.height;
      const px0 = CLOCK_W / worldPerPx(d0), px1 = r.width * 1.25;
      _ndc.copy(_a).project(camera);
      const x1 = ((r.left + r.width / 2 - stageRect.left) / stageRect.width) * 2 - 1;
      const y1 = -(((r.top + r.height / 2 - stageRect.top) / stageRect.height) * 2 - 1);
      _ndc.set(THREE.MathUtils.lerp(_ndc.x, x1, k), THREE.MathUtils.lerp(_ndc.y, y1, k) + Math.sin(k * Math.PI) * 0.12, 0.5)
        .unproject(camera);
      total.root.visible = true;
      total.red(turn.points < 0);
      total.set(turn.points);
      total.root.position.copy(_ndc).sub(camera.position).normalize().multiplyScalar(d).add(camera.position);
      total.root.scale.setScalar((THREE.MathUtils.lerp(px0, px1, k) * worldPerPx(d)) / CLOCK_W);
    } else {
      const k = clamp01((drop - DROP_S) / SUM_S);
      const v = turn.from + (turn.to - turn.from) * (1 - (1 - k) ** 3);
      if (String(Math.round(v)) !== chip.text && k < 1) flipOnce();
      shownScore.set(turn.id, v);
      drawChip(turn.id);
    }
  });
  if (drop >= DROP_S && !tally.dropped) {
    tally.dropped = true;
    if (tally.at === undefined) clunk();
    for (const turn of turns) {
      const li = chips.get(turn.id)?.li;
      if (li) { li.classList.remove('landed'); void li.offsetWidth; li.classList.add('landed'); }
    }
  }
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
  if (state.phase !== 'playing') endTally();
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
  syncDiscos(state.phase === 'playing' ? state.game : undefined);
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
// tv.html?lab (dev only): a game run right in the page, no room on the server (client/tv/lab.ts).
const LAB = import.meta.env.DEV && new URLSearchParams(location.search).has('lab');
if (LAB) void import('./lab.ts').then(m => m.startLab(render));
else {
  socket.on('connect', hello);
  if (socket.connected) hello();
}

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
  updateTally();
  updateDiscos(dt);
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
if (location.hostname === 'localhost') (window as unknown as { __tv: unknown }).__tv = {
  camera, avatars, audioState, clunk, flip, get shot() { return shot; }, get tally() { return tally; }, get game() { return current?.game; }, get discos() { return discos.length; },
  /** Dev: where the bottom edge of a shot's picture meets the floor (z), e.g. { kind: 'read', n: 4, down: true }. */
  floorBottom(s: Shot) {
    const v = shotView(s);
    const ray = inPicture(v, 0, -1, 1).sub(v.pos).normalize();
    return v.pos.z + ray.z * (-v.pos.y / ray.y);
  },
  /** Replays the tally with made-up points, frozen at t seconds (undefined: let it run; null: drop it). */
  tallyAt(t: number | undefined | null, points = [640, -880, 0, 120, -40, 300, 80, -500]) {
    if (t === null) { if (tally) tally.at = undefined; endTally(); return; }
    if (!current?.game) return;
    const g = current.game, ps = current.players;
    const pts = (i: number) => points[i % points.length];
    if (!tally) startTally(current, { ...g, stepStartedAt: Date.now() + clockOffset,
      // Buffs to look at: the first player doubled, the second at two parties, the third bet on the first.
      parts: Object.fromEntries(ps.map((p, i) => {
        const v = pts(i), part: Gain = v > 0 ? { rank: 210, speed: v - 210, total: v } : { rank: 0, speed: v, total: v };
        if (i === 0) Object.assign(part, { doubler: v, total: 2 * v });
        if (i === 1) Object.assign(part, { party: [v, v], total: 3 * v });
        if (i === 2) Object.assign(part, { bet: 2 * pts(0), betOn: ps[0].id, total: v + 2 * pts(0) });
        return [p.id, part];
      })),
      gained: Object.fromEntries(ps.map((p, i) => [p.id, pts(i)])),
      scores: Object.fromEntries(ps.map((p, i) => [p.id, (g.scores[p.id] ?? 0) + pts(i)])) });
    tally!.at = t ?? undefined;
  },
};
