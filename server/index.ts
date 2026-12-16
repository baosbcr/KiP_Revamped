// One process serves everything on one port: the TV page, the phone page, and the Socket.IO game channel.
import express from 'express';
import { createServer } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { Rooms, RoomError, type Room } from './rooms.ts';
import { questionsForGame } from './questions.ts';
import { lanCert } from './lan-cert.ts';
import { DEBUFFS, QUESTIONS_PER_GAME, type ClientToServer, type Debuffs, type ServerToClient } from '../shared/protocol.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? 3443);
const isProd = process.env.NODE_ENV === 'production';

interface SocketData { code?: string; role?: 'tv' | 'player'; playerId?: string }
type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

/** The address phones should use. Prefers home-router ranges over virtual adapters (WSL, Hyper-V, VPNs). */
function lanAddress(): string {
  const all = Object.values(networkInterfaces()).flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a!.address);
  const rank = (ip: string) => ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
  return all.sort((a, b) => rank(a) - rank(b))[0] ?? 'localhost';
}
// Looked up on every use, so switching networks (e.g. to a phone hotspot) needs no restart. The TV picks it up
// on the next broadcast, or on a reload.
const host = () => process.env.PUBLIC_HOST ?? lanAddress();
const joinUrl = (code: string) => `http://${host()}:${PORT}/?r=${code}`;

const app = express();
const http = createServer(app);
const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(http);
// The same game over HTTPS too (lan-cert.ts), for the phone features that need it. Both share one Socket.IO.
const tls = lanCert(host());
const https = tls ? createHttps(tls, app) : null;
if (https) io.attach(https);
const rooms = new Rooms();

app.get('/tv', (_req, res) => res.redirect('/tv.html'));

// The phone lab's debuffs, set from the PC (dev only): GET /lab/debuffs?bomble=2&gloop=1&freeze=0 changes any of
// them (and nibblers=), plain GET /lab/debuffs reads them. The lab polls it, so the phone only needs its "New
// question" button.
const labDebuffs = { bomble: 0, gloop: 0, freeze: 0, nibblers: 0 };
if (!isProd) app.get('/lab/debuffs', (req, res) => {
  for (const k of Object.keys(labDebuffs) as (keyof typeof labDebuffs)[]) {
    const v = Number(req.query[k]);
    if (req.query[k] !== undefined && Number.isInteger(v)) labDebuffs[k] = Math.max(0, Math.min(5, v));
  }
  res.set('Cache-Control', 'no-store').json(labDebuffs);
});

// Debuffs in a real game, until Power Plays deliver them (dev only): GET /dev/debuff?player=Jo&bomble=2&gloop=1
// adds stacks to that player's next question (negative takes them off), plus room=CODE when more than one game runs.
// Plain GET /dev/debuff lists what's on and what's waiting.
if (!isProd) app.get('/dev/debuff', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const q = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : undefined);
  const code = q('room');
  const live = rooms.all().filter(r => r.phase === 'playing');
  const room = code ? rooms.get(code) : live.length === 1 ? live[0] : undefined;
  if (!room) return void res.status(400).json({ error: code ? 'No game with that code.' : `${live.length} games running: add room=CODE.` });
  const who = q('player');
  if (who) {
    const give: Debuffs = {};
    for (const k of DEBUFFS) if (q(k) !== undefined) give[k] = Number(q(k));
    try {
      const r = rooms.giveDebuffs(room, who, give);
      log(room, `debuffs for ${r.player} next question: ${JSON.stringify(r.next)}`);
      broadcast(room);
    } catch (err) {
      return void res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }
  const g = room.game!, name = (id: string) => room.players.find(p => p.id === id)?.name ?? id;
  const named = (m: Map<string, Debuffs>) => Object.fromEntries([...m].map(([id, d]) => [name(id), d]));
  res.json({ room: room.code, question: g.index + 1, step: g.step, now: named(g.debuffs), next: named(g.next) });
});

// Random Power Plays each question (dev only, on by default there): GET /dev/powers?random=0 turns them off for
// (and ?only=bet,party draws just those)
// games started after, random=1 back on. Plain GET reads it.
rooms.randomPowers = !isProd;
if (!isProd) app.get('/dev/powers', (req, res) => {
  if (req.query.random === '0' || req.query.random === '1') rooms.randomPowers = req.query.random === '1';
  // only=doubler,party: draw just these, for games started after (only= alone: all of them again).
  if (typeof req.query.only === 'string') rooms.powerPool = req.query.only.split(',').filter(Boolean) as typeof rooms.powerPool;
  res.set('Cache-Control', 'no-store').json({ random: rooms.randomPowers, only: rooms.powerPool });
});

// Sensor check for any phone browser (dev only): open /dev/sensors on the phone over https, read what it sent
// with GET /dev/sensors/last on the PC.
const sensorReports: unknown[] = [];
if (!isProd) {
  app.get('/dev/sensors', (_req, res) =>
    res.set('Cache-Control', 'no-store').sendFile(fileURLToPath(new URL('../scripts/sensor-test.html', import.meta.url))));
  app.post('/dev/sensors', express.json({ limit: '200kb' }), (req, res) => {
    sensorReports.push({ at: new Date().toISOString(), ...req.body });
    console.log(`[sensors] ${req.body?.stage} from ${String(req.body?.ua).slice(0, 80)}`);
    res.sendStatus(204);
  });
  app.get('/dev/sensors/last', (_req, res) => res.set('Cache-Control', 'no-store').json(sensorReports.slice(-6)));
}

if (isProd) {
  app.use(express.static(fileURLToPath(new URL('../dist/client/', import.meta.url))));
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: false }, appType: 'mpa' });
  app.use(vite.middlewares);
}

const log = (room: Room, msg: string) => console.log(`[${room.code}] ${msg}`);

/** Rooms fetching questions right now, so a double click doesn't start two games. */
const starting = new Set<string>();

// One timer per room, always set for the end of the current game step.
const stepTimers = new Map<string, NodeJS.Timeout>();

function schedule(room: Room) {
  clearTimeout(stepTimers.get(room.code));
  stepTimers.delete(room.code);
  if (room.phase !== 'playing' || !room.game) return;
  const wait = Math.max(0, room.game.stepEndsAt - Date.now());
  stepTimers.set(room.code, setTimeout(() => {
    if (rooms.tick(room)) {
      const g = room.game!;
      log(room, room.phase === 'over' ? 'game over' : `question ${g.index + 1}: ${g.step}`);
    }
    broadcast(room);
  }, wait));
}

/** Sends the room state to everyone, and re-arms the step timer to match it. */
function broadcast(room: Room) {
  io.to(room.code).emit('room:state', rooms.publicState(room, joinUrl(room.code)));
  schedule(room);
}

/** Sends every face mask to one socket: a TV that just (re)attached. */
function sendMasks(room: Room, socketId: string) {
  for (const p of room.players) if (p.mask) io.to(socketId).emit('room:mask', { playerId: p.id, dataUrl: p.mask });
}

/**
 * Wraps a handler so bad input or a thrown error answers the caller instead of crashing the server.
 * Payloads are typed for convenience, but they come off the network, so handlers still treat them as untrusted.
 */
function safe<F extends (...args: any[]) => void>(fn: F): F {
  return ((...args: unknown[]) => {
    const cb = args.at(-1);
    if (typeof cb !== 'function') return; // every client call expects an answer; ignore malformed ones
    try {
      fn(...args);
    } catch (err) {
      if (!(err instanceof RoomError)) console.error(err);
      cb({ ok: false, error: err instanceof RoomError ? err.message : 'Something went wrong.' });
    }
  }) as F;
}

function roomOf(socket: GameSocket, role: 'tv' | 'player'): Room {
  const room = socket.data.code ? rooms.get(socket.data.code) : undefined;
  if (!room || socket.data.role !== role) throw new RoomError('Not connected to a game.');
  return room;
}

function attachTv(socket: GameSocket, room: Room) {
  room.tvSocketId = socket.id;
  socket.data = { code: room.code, role: 'tv' };
  socket.join(room.code);
}

io.on('connection', (socket: GameSocket) => {
  socket.on('tv:create', safe(cb => {
    const room = rooms.create();
    attachTv(socket, room);
    log(room, `created by a TV (${socket.handshake.headers['user-agent']?.match(/Firefox|Edg|Chrome|Safari/)?.[0] ?? 'browser'})`);
    cb({ ok: true, code: room.code, tvToken: room.tvToken });
    broadcast(room);
  }));

  socket.on('tv:resume', safe((p, cb) => {
    const room = rooms.resumeTv(p?.code, p?.tvToken);
    attachTv(socket, room);
    cb({ ok: true, code: room.code, tvToken: room.tvToken });
    broadcast(room);
    sendMasks(room, socket.id);
  }));

  socket.on('tv:start', safe(cb => {
    const room = roomOf(socket, 'tv');
    rooms.checkStart(room);
    if (starting.has(room.code)) throw new RoomError('Starting…');
    starting.add(room.code);
    questionsForGame(QUESTIONS_PER_GAME, msg => log(room, msg)).then(({ questions, source }) => {
      try {
        rooms.start(room, questions); // checks again: someone may have unlocked while we fetched
        log(room, `game started: ${questions.length} questions from ${source}`);
        cb({ ok: true });
        broadcast(room);
      } catch (err) {
        cb({ ok: false, error: err instanceof RoomError ? err.message : 'Something went wrong.' });
      }
    }).finally(() => starting.delete(room.code));
  }));

  socket.on('tv:again', safe(cb => {
    const room = roomOf(socket, 'tv');
    rooms.again(room);
    cb({ ok: true });
    broadcast(room);
  }));

  socket.on('player:answer', safe((p, cb) => {
    const room = roomOf(socket, 'player');
    const playerId = socket.data.playerId!;
    rooms.answer(room, playerId, p?.index, p?.choice);
    cb({ ok: true });
    socket.emit('game:mine', rooms.mine(room, playerId)!);
    broadcast(room);
  }));

  socket.on('player:join', safe((p, cb) => {
    const { room, player } = rooms.join(p?.code, p?.name, p?.token);
    player.socketId = socket.id;
    socket.data = { code: room.code, role: 'player', playerId: player.id };
    socket.join(room.code);
    log(room, `${player.name} joined from ${socket.handshake.address} (${room.players.length} players)`);
    cb({ ok: true, playerId: player.id, token: player.token });
    broadcast(room);
    // A reloaded phone gets its own face back, so its preview survives.
    if (player.mask) socket.emit('room:mask', { playerId: player.id, dataUrl: player.mask });
    const mine = rooms.mine(room, player.id);
    if (mine) socket.emit('game:mine', mine);
  }));

  socket.on('player:color', safe((p, cb) => {
    const room = roomOf(socket, 'player');
    rooms.setColor(room, socket.data.playerId!, p?.color);
    cb({ ok: true });
    broadcast(room);
  }));

  socket.on('player:ready', safe((p, cb) => {
    const room = roomOf(socket, 'player');
    rooms.setReady(room, socket.data.playerId!, p?.ready);
    cb({ ok: true });
    log(room, `${room.players.find(pl => pl.id === socket.data.playerId)?.name} ${p.ready ? 'locked in' : 'unlocked'}`);
    broadcast(room);
  }));

  socket.on('player:mask', safe((p, cb) => {
    const room = roomOf(socket, 'player');
    const playerId = socket.data.playerId!;
    rooms.setMask(room, playerId, p?.dataUrl);
    const dataUrl = room.players.find(pl => pl.id === playerId)?.mask ?? null;
    cb({ ok: true });
    if (room.tvSocketId) io.to(room.tvSocketId).emit('room:mask', { playerId, dataUrl });
    log(room, `${room.players.find(pl => pl.id === playerId)?.name} ${dataUrl ? `set a face (${Math.round(dataUrl.length / 1024)} kB)` : 'removed their face'}`);
    broadcast(room);
  }));

  socket.on('disconnect', () => {
    const room = socket.data.code ? rooms.get(socket.data.code) : undefined;
    if (!room) return;
    if (socket.data.role === 'tv' && room.tvSocketId === socket.id) room.tvSocketId = undefined;
    const player = room.players.find(p => p.id === socket.data.playerId);
    // Only the player's latest socket counts. An old socket closing after a reconnect must not mark them offline.
    if (player && player.socketId === socket.id) {
      player.connected = false;
      log(room, `${player.name} dropped`);
      rooms.closeIfAllIn(room); // don't keep everyone waiting on a phone that left
      broadcast(room);
    }
  });
});

setInterval(() => {
  for (const code of rooms.sweep(30 * 60_000)) { clearTimeout(stepTimers.get(code)); stepTimers.delete(code); }
}, 60_000).unref();

// '::' listens on IPv6 and IPv4 at once. IPv6 is a useful second path on networks where IPv4 misbehaves
// (an address clash on the home LAN hid a phone's IPv4 replies, 2026-10-29).
http.listen(PORT, '::', () => {
  console.log(`KiP Revamped is running.`);
  console.log(`  TV:     http://localhost:${PORT}/tv`);
  console.log(`  Phones: http://${host()}:${PORT}/   (same Wi-Fi)`);
});
https?.listen(HTTPS_PORT, '::', () => {
  console.log(`  HTTPS:  https://${host()}:${HTTPS_PORT}/   (self-signed: the phone warns once, tap Advanced → Proceed)`);
});
if (!https) console.log('  (No HTTPS: openssl not found.)');
