import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rooms, RoomError, cleanName } from './rooms.ts';
import { ANSWER_MS, MAX_PLAYERS, REVEAL_MS, TALLY_MS } from '../shared/protocol.ts';
import { ALL_IN_BEAT_MS, pointsFor, type Question } from './game.ts';
import { fromPack, shuffle, toQuestion } from './questions.ts';
import type { Room, Player } from './rooms.ts';

const FACE = 'data:image/jpeg;base64,' + 'A'.repeat(100);
const Q = (correct = 0): Question => ({ category: 'Test', difficulty: 'easy', question: '?', answers: ['a', 'b', 'c', 'd'], correct });
/** Gives a player a face and locks them in, the way a phone would. */
function lockIn(rooms: Rooms, room: Room, player: Player) {
  rooms.setMask(room, player.id, FACE);
  rooms.setReady(room, player.id, true);
}

test('room codes are 4 letters with no I or O', () => {
  const rooms = new Rooms();
  for (let i = 0; i < 200; i++) assert.match(rooms.create().code, /^[A-HJ-NP-Z]{4}$/);
});

test('players get unique colours, and the room caps at MAX_PLAYERS', () => {
  const rooms = new Rooms();
  const { code } = rooms.create();
  for (let i = 0; i < MAX_PLAYERS; i++) rooms.join(code, `P${i}`);
  const colours = new Set(rooms.get(code)!.players.map(p => p.color));
  assert.equal(colours.size, MAX_PLAYERS);
  assert.throws(() => rooms.join(code, 'Late'), RoomError);
});

test('codes are case-insensitive and names are cleaned', () => {
  const rooms = new Rooms();
  const { code } = rooms.create();
  const { player } = rooms.join(code.toLowerCase(), '  Ana \n  Maria  ');
  assert.equal(player.name, 'Ana Maria');
  assert.equal(cleanName('x'.repeat(40)).length, 16);
  assert.throws(() => rooms.join(code, '   '), /name/);
  assert.throws(() => rooms.join('ZZZZ', 'Bo'), /No game/);
});

test('a token reconnects the same player', () => {
  const rooms = new Rooms();
  const { code } = rooms.create();
  const { player } = rooms.join(code, 'Rui');
  player.connected = false;
  const again = rooms.join(code, 'whatever', player.token).player;
  assert.equal(again.id, player.id);
  assert.equal(again.connected, true);
});

test('a name can be reclaimed only while its player is disconnected', () => {
  const rooms = new Rooms();
  const { code } = rooms.create();
  const { player } = rooms.join(code, 'Joao');
  assert.throws(() => rooms.join(code, 'joao'), /taken/);
  player.connected = false;
  assert.equal(rooms.join(code, 'JOAO').player.id, player.id);
});

test('newcomers cannot join after the start, but dropped players can rejoin', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const b = rooms.join(room.code, 'B').player;
  lockIn(rooms, room, a);
  lockIn(rooms, room, b);
  rooms.start(room, [Q()]);
  assert.throws(() => rooms.join(room.code, 'C'), /started/);
  a.connected = false;
  assert.equal(rooms.join(room.code, 'A').player.id, a.id);
});

test('start needs two connected players, all locked in', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const b = rooms.join(room.code, 'B').player;
  const c = rooms.join(room.code, 'Cat').player;
  lockIn(rooms, room, a);
  b.connected = false;
  c.connected = false;
  assert.throws(() => rooms.start(room, [Q()]), /at least 2/);
  b.connected = true;
  assert.throws(() => rooms.start(room, [Q()]), /Waiting for B to lock in/);
  lockIn(rooms, room, b);
  rooms.start(room, [Q()]); // Cat is offline, so they don't hold the game up
  assert.equal(room.phase, 'playing');
});

test('lock-in needs a face, freezes your look, and can be undone', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  assert.throws(() => rooms.setReady(room, a.id, true), /face first/);
  lockIn(rooms, room, a);
  assert.equal(rooms.publicState(room, '').players[0].ready, true);
  assert.throws(() => rooms.setColor(room, a.id, '#e85fa8'), /Unlock first/);
  assert.throws(() => rooms.setMask(room, a.id, null), /Unlock first/);
  assert.throws(() => rooms.setReady(room, a.id, 'yes'), RoomError);
  rooms.setReady(room, a.id, false);
  rooms.setColor(room, a.id, '#e85fa8');
  assert.equal(a.color, '#e85fa8');
});

test('colours must be from the palette and free', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const b = rooms.join(room.code, 'B').player;
  assert.throws(() => rooms.setColor(room, b.id, a.color), /already/);
  assert.throws(() => rooms.setColor(room, b.id, '#000000'), /Unknown/);
  rooms.setColor(room, b.id, '#e85fa8');
  assert.equal(b.color, '#e85fa8');
});

test('masks accept small image data URLs only, and can be removed', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const jpeg = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
  rooms.setMask(room, a.id, jpeg);
  assert.equal(rooms.publicState(room, '').players[0].hasMask, true);
  assert.throws(() => rooms.setMask(room, a.id, 'data:text/html;base64,AAAA'), /photo/);
  assert.throws(() => rooms.setMask(room, a.id, 'data:image/jpeg;base64,<script>'), /photo/);
  assert.throws(() => rooms.setMask(room, a.id, 'data:image/jpeg;base64,' + 'A'.repeat(400_000)), /photo/);
  assert.throws(() => rooms.setMask(room, 'nobody', jpeg), /not in this game/);
  rooms.setMask(room, a.id, null);
  assert.equal(rooms.publicState(room, '').players[0].hasMask, false);
});

test('sweep removes only idle, empty rooms', () => {
  let t = 0;
  const rooms = new Rooms(() => t);
  const idle = rooms.create();
  const busy = rooms.create();
  rooms.join(busy.code, 'A');
  t = 10_000;
  assert.deepEqual(rooms.sweep(5_000), [idle.code]);
  assert.ok(rooms.get(busy.code));
});

test('the TV can resume only with its token', () => {
  const rooms = new Rooms();
  const room = rooms.create();
  assert.equal(rooms.resumeTv(room.code, room.tvToken), room);
  assert.throws(() => rooms.resumeTv(room.code, 'nope'), /no longer/);
});

/** A started two-player game on a controllable clock. */
function started(questions: Question[]) {
  const clock = { t: 1_000 };
  const rooms = new Rooms(() => clock.t);
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const b = rooms.join(room.code, 'B').player;
  lockIn(rooms, room, a);
  lockIn(rooms, room, b);
  rooms.start(room, questions);
  openAnswers(clock, rooms, room);
  return { clock, rooms, room, a, b };
}

/** Past the boxes and read steps, to the moment the answers open. */
function openAnswers(clock: { t: number }, rooms: Rooms, room: ReturnType<Rooms['create']>) {
  for (let i = 0; i < 2 && room.game!.step !== 'question'; i++) { clock.t = room.game!.stepEndsAt; rooms.tick(room); }
}

test('speed scoring: full bonus at once, base points at the buzzer', () => {
  assert.equal(pointsFor(0), 1000);
  assert.equal(pointsFor(ANSWER_MS / 2), 750);
  assert.equal(pointsFor(ANSWER_MS), 500);
  assert.equal(pointsFor(ANSWER_MS * 2), 500);
});

test('answers stay secret until the reveal, then one tally adds the points', () => {
  const { clock, rooms, room, a, b } = started([Q(2), Q(0)]);
  clock.t += ANSWER_MS / 2;
  rooms.answer(room, a.id, 0, 2); // right, halfway
  let view = rooms.publicState(room, '').game!;
  assert.deepEqual(view.answered, [a.id]);
  assert.equal(view.correct, undefined);
  assert.equal(view.choices, undefined);

  rooms.answer(room, b.id, 0, 1); // wrong; everyone's in, so the window closes after a short beat
  assert.equal(room.game!.stepEndsAt, clock.t + ALL_IN_BEAT_MS);
  assert.equal(rooms.tick(room), false);
  clock.t += ALL_IN_BEAT_MS;
  assert.equal(rooms.tick(room), true);
  view = rooms.publicState(room, '').game!;
  assert.equal(view.step, 'reveal');
  assert.equal(view.correct, 2);
  assert.deepEqual(view.choices, { [a.id]: 2, [b.id]: 1 });
  assert.deepEqual(view.gained, { [a.id]: 750, [b.id]: 0 });
  assert.deepEqual(view.scores, { [a.id]: 0, [b.id]: 0 }); // not added until the tally

  clock.t += REVEAL_MS;
  rooms.tick(room);
  view = rooms.publicState(room, '').game!;
  assert.equal(view.step, 'tally');
  assert.deepEqual(view.scores, { [a.id]: 750, [b.id]: 0 });

  clock.t += TALLY_MS;
  rooms.tick(room);
  view = rooms.publicState(room, '').game!;
  assert.equal(view.step, 'read'); // the next question shows, its answers don't yet
  assert.equal(view.index, 1);
  assert.deepEqual(view.answers, ['', '', '', '']);
  assert.deepEqual(view.answered, []);
  assert.throws(() => rooms.answer(room, a.id, 1, 0), /Too late/);
  openAnswers(clock, rooms, room);
  assert.equal(rooms.publicState(room, '').game!.answers.length, 4);
  assert.notEqual(rooms.publicState(room, '').game!.answers[0], '');
});

test('the first answer is final, and late or stale taps are refused', () => {
  const { clock, rooms, room, a, b } = started([Q(), Q()]);
  assert.throws(() => rooms.answer(room, a.id, 1, 0), /Too late/); // a tap meant for another question
  assert.throws(() => rooms.answer(room, a.id, 0, 4), /went wrong/);
  assert.throws(() => rooms.answer(room, a.id, 0, '1'), /went wrong/);
  rooms.answer(room, a.id, 0, 0);
  assert.throws(() => rooms.answer(room, a.id, 0, 1), /already/);
  clock.t += ANSWER_MS + 1;
  assert.throws(() => rooms.answer(room, b.id, 0, 0), /Too late/);
  rooms.tick(room);
  assert.deepEqual(rooms.publicState(room, '').game!.gained, { [a.id]: 1000, [b.id]: 0 });
});

test('a dropped player does not hold up the answer window', () => {
  const { clock, rooms, room, a, b } = started([Q()]);
  rooms.answer(room, a.id, 0, 0);
  assert.equal(room.game!.stepEndsAt, clock.t + ANSWER_MS);
  b.connected = false;
  assert.equal(rooms.closeIfAllIn(room), true);
  assert.equal(room.game!.stepEndsAt, clock.t + ALL_IN_BEAT_MS);
});

test('after the last tally the game is over, and the host can go again', () => {
  const { clock, rooms, room, a } = started([Q()]);
  rooms.answer(room, a.id, 0, 0);
  for (const ms of [ANSWER_MS, REVEAL_MS, TALLY_MS]) { clock.t += ms; rooms.tick(room); }
  assert.equal(room.phase, 'over');
  assert.equal(rooms.publicState(room, '').game!.scores[a.id], 1000);
  assert.equal(rooms.tick(room), false);
  rooms.again(room);
  assert.equal(room.phase, 'lobby');
  assert.equal(rooms.publicState(room, '').game, undefined);
  rooms.start(room, [Q()]); // still locked in, so it can start straight away
});

test('a phone gets its own answer back after a reload', () => {
  const { rooms, room, a, b } = started([Q()]);
  rooms.answer(room, a.id, 0, 3);
  assert.deepEqual(rooms.mine(room, a.id), { index: 0, choice: 3 });
  assert.deepEqual(rooms.mine(room, b.id), { index: 0, choice: null });
});

test('debuffs wait for the next question, stack with a cap, and last that question only', () => {
  const { clock, rooms, room, a, b } = started([Q(), Q(), Q()]);
  assert.deepEqual(rooms.giveDebuffs(room, 'a', { bomble: 2, gloop: 1 }).next, { bomble: 2, gloop: 1 }); // by name, any case
  rooms.giveDebuffs(room, a.id, { bomble: 9, gloop: -1, freeze: 1.5 }); // capped, taken off, and junk ignored
  assert.throws(() => rooms.giveDebuffs(room, 'nobody', { gloop: 1 }), /No player/);
  let view = rooms.publicState(room, '').game!;
  assert.deepEqual(view.debuffs, {}); // not on this question
  assert.deepEqual(view.next, { [a.id]: { bomble: 5 } });

  const nextQuestion = () => { for (const ms of [ANSWER_MS, REVEAL_MS, TALLY_MS]) { clock.t += ms; rooms.tick(room); } };
  const boxes = () => rooms.publicState(room, '').game!;
  nextQuestion();
  view = boxes();
  assert.equal(view.index, 1);
  assert.equal(view.step, 'boxes'); // five boxes to throw first, each from the only other player
  assert.equal(view.throws.length, 5);
  assert.ok(view.throws.every(t => t.from === b.id && t.to === a.id && t.power === 'bomble'));
  assert.deepEqual(view.debuffs, { [a.id]: { bomble: 5 } });
  assert.deepEqual(view.next, {});
  openAnswers(clock, rooms, room);
  rooms.giveDebuffs(room, b.id, { nibblers: 1 });
  nextQuestion();
  view = rooms.publicState(room, '').game!;
  assert.deepEqual(view.debuffs, { [b.id]: { nibblers: 1 } }); // a's are gone
});

test('questions: shuffled answers keep track of the right one, and the local pack is valid', () => {
  const seq = [0.9, 0.1, 0.5];
  let i = 0;
  const q = toQuestion({ category: 'c', difficulty: 'easy', question: 'q', correct: 'yes', wrong: ['n1', 'n2', 'n3'] }, () => seq[i++ % 3]);
  assert.equal(q.answers[q.correct], 'yes');
  assert.deepEqual([...shuffle([1, 2, 3, 4])].sort(), [1, 2, 3, 4]);
  const pack = fromPack(100);
  assert.ok(pack.length >= 9);
  for (const p of pack) {
    assert.equal(p.answers.length, 4);
    assert.equal(new Set(p.answers).size, 4);
    assert.ok(p.correct >= 0);
  }
});

test('random powers: each player throws one random debuff at an opponent, and the boxes come first', () => {
  const clock = { t: 1_000 };
  const rooms = new Rooms(() => clock.t);
  rooms.randomPowers = true;
  const room = rooms.create();
  const a = rooms.join(room.code, 'A').player;
  const b = rooms.join(room.code, 'B').player;
  lockIn(rooms, room, a);
  lockIn(rooms, room, b);
  rooms.start(room, [Q(), Q()]);
  const view = rooms.publicState(room, '').game!;
  assert.equal(view.step, 'boxes');
  assert.equal(view.throws.length, 2);
  for (const t of view.throws) {
    assert.notEqual(t.from, t.to);
    assert.equal(view.debuffs[t.to][t.power]! >= 1, true);
  }
  assert.deepEqual(view.answers, ['', '', '', '']);
  assert.throws(() => rooms.answer(room, a.id, 0, 0), /Too late/); // nothing to answer during the boxes
});
