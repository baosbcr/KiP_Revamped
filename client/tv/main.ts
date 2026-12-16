import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import QRCode from 'qrcode';
import { socket, session } from '../net.ts';
import { Avatar, IDLE, loadCharacter } from './avatar.ts';
import { ArenaStage, STAGE_WIDTH, WAIT_Z, ARENA_Z } from './arenas.ts';
import { speak, toggleMute } from './voice.ts';
import {
  ANSWER_MS, ARENAS, MIN_PLAYERS, MAX_PLAYERS, type GameView, type PublicPlayer, type RoomState,
} from '../../shared/protocol.ts';

const SPACING = 1.4;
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
new ResizeObserver(resize).observe(stage);

// ---- avatars ----
const avatars = new Map<string, Avatar>();
const gltf = await loadCharacter();
const charHeight = new Avatar(gltf).height;
const camTarget = new THREE.Vector3(), lookTarget = new THREE.Vector3();

/** What the camera frames: the lobby line-up, or the whole arena stage. */
let shot: { kind: 'lineup'; n: number } | { kind: 'arenas' } = { kind: 'lineup', n: 0 };
function frame() {
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
  if (shot.kind === 'lineup') {
    // Fit the whole row horizontally with a little margin, whatever the screen's aspect ratio.
    const width = Math.max(4, shot.n * SPACING + 1);
    const dist = Math.max(width / 2 / Math.tan(hfov / 2), charHeight * 3.2);
    camTarget.set(0, charHeight * 1.1 + dist * 0.12, dist);
    lookTarget.set(0, charHeight * 0.55, 0);
  } else {
    // Higher up and tilted down, so the floor panels read. The question box covers the top of the picture.
    // The front edge of the arenas is nearer the camera than the look point, so it needs extra margin.
    const dist = ((STAGE_WIDTH + 1.5) / 2 / Math.tan(hfov / 2)) * 1.1;
    camTarget.set(0, dist * 0.5, ARENA_Z + dist * 0.85);
    lookTarget.set(0, 0.6, (ARENA_Z + WAIT_Z) / 2 + 0.4);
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
  const left = state.players.filter(p => !spots.has(p.id));
  left.forEach((p, k) => spots.set(p.id, [lineX(k, left.length, Math.min(SPACING, 13 / Math.max(1, left.length))), WAIT_Z]));
  return spots;
}

function waitingSpots(players: PublicPlayer[]) {
  const spacing = Math.min(SPACING, 13 / Math.max(1, players.length));
  return new Map(players.map((p, i) => [p.id, [lineX(i, players.length, spacing), WAIT_Z] as [number, number]]));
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
  const fresh = staged !== '' && key !== staged; // a real transition, not a TV reload
  const reload = staged === '';
  if (key !== staged) clearTimeout(lightTimer);

  shot = { kind: 'arenas' };
  arenas.show(true);
  $('qnum').textContent = `Question ${g.index + 1} of ${g.total} · ${g.category}`;
  $('qtext').textContent = g.question;
  $('qbox').classList.toggle('done', g.step !== 'question');

  for (const p of state.players) avatars.get(p.id)?.setAnswered(g.step === 'question' && g.answered.includes(p.id));
  wearDebuffs(state, g);

  if (g.step === 'question') {
    if (key !== staged) {
      arenas.setAnswers(g.answers);
      arenas.light(null);
      const spots = waitingSpots(state.players);
      for (const p of state.players) {
        const a = avatars.get(p.id)!;
        const [x, z] = spots.get(p.id)!;
        if (reload) a.place(x, z); else a.walkTo(x, z, 1.2);
        if (!reload) a.dropBombs(); // Bomble: the nukes drop onto their phones as the question comes up
      }
      speak(g.question);
    }
    // A little fiddle when someone locks in, so the room sees who's still thinking.
    for (const id of g.answered) {
      const a = avatars.get(id);
      if (a && !a.root.userData.answeredQ?.includes(g.index)) {
        a.root.userData.answeredQ = [...(a.root.userData.answeredQ ?? []), g.index];
        if (!reload && !a.walking) a.play('Use_Item', IDLE);
      }
    }
  } else if (key !== staged && (g.step === 'reveal' || reload)) {
    arenas.setAnswers(g.answers);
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

// ---- scoreboard (side panel) ----
const shownScore = new Map<string, number>();
let countAnim = 0;
/**
 * Debuffs on the characters (DESIGN.md, Power Plays). Freeze and Gloop show for the question they're on. Bomble's plane
 * circles from the moment it's given, drops its nuke as the question comes up, and leaves when that question ends.
 * Nibblers has no TV look yet.
 */
function wearDebuffs(state: RoomState, g: GameView | undefined) {
  for (const p of state.players) {
    const a = avatars.get(p.id);
    if (!a) continue;
    const on = g?.step === 'question' ? g.debuffs[p.id] ?? {} : {};
    const next = g?.next[p.id] ?? {};
    a.setCondition('freeze', on.freeze ?? 0);
    a.setCondition('gloop', on.gloop ?? 0);
    a.setCondition('bomble', Math.max(on.bomble ?? 0, next.bomble ?? 0));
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
      wearDebuffs(state, undefined);
    }
    renderLobby(state);
  } else if (state.phase === 'over' && state.game) { wearDebuffs(state, undefined); renderOver(state, state.game); }
  else if (state.game) renderGame(state, state.game);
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
  for (const a of avatars.values()) a.update(dt);
  arenas.update();
  camera.position.lerp(camTarget, Math.min(1, dt * 2));
  look.lerp(lookTarget, Math.min(1, dt * 2));
  camera.lookAt(look);
  // The timer runs on the server's clock, the same one the phones use.
  const left = current?.game?.step === 'question' ? Math.max(0, answerEndsAt - (Date.now() + clockOffset)) : 0;
  bar.style.transform = `scaleX(${left / ANSWER_MS})`;
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
