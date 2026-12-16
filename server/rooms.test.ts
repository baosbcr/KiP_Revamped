import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rooms, RoomError, cleanName } from './rooms.ts';
import { ANSWER_MS, MAX_PLAYERS, REVEAL_MS, TALLY_EACH_MS, TALLY_END_MS, groupsOf, tallyOrder, type Debuff, type Gain } from '../shared/protocol.ts';
import { ALL_IN_BEAT_MS, scoreQuestion, withBuffs, type Buffs, type Question } from './game.ts';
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

test('bounce-back scoring: the doc\'s examples', () => {
  // Leader 3000 ahead of last place (both connected), one other player on 1500.
  const scores = new Map([['lead', 3000], ['mid', 1500], ['last', 0]]);
  const all = [...scores.keys()];
  const at = (entries: [string, number, number][]) => new Map(entries.map(([id, choice, t]) => [id, { choice, t }]));
  // Fast wrong (2 s): the leader loses 880, last place 88.
  let g = scoreQuestion(scores, all, at([['lead', 1, 2], ['last', 1, 2]]), 0);
  assert.equal(g.get('lead')!.total, -880);
  assert.equal(g.get('last')!.total, -90);
  // Slow wrong (15 s) costs last place about 41.
  assert.equal(scoreQuestion(scores, all, at([['last', 1, 15]]), 0).get('last')!.total, -40);
  // Fast right (2 s): leader 202 + rank, last place 404 + rank. Last answered first.
  g = scoreQuestion(scores, all, at([['last', 0, 2], ['lead', 0, 2.5], ['mid', 0, 0.2]]), 0);
  assert.deepEqual(g.get('mid'), { rank: 300, speed: 380, total: 680 }); // 1500 ahead: hi 375, full weight
  assert.equal(g.get('last')!.rank, 250);
  assert.equal(g.get('last')!.speed, 400);
  assert.equal(g.get('lead')!.rank, 210);
  assert.deepEqual(tallyOrder(Object.fromEntries(g), ['lead', 'mid', 'last']), ['mid', 'last', 'lead']);
  // No answer costs nothing.
  assert.deepEqual(g.size, 3);
  assert.deepEqual(scoreQuestion(scores, all, at([]), 0).get('lead'), { rank: 0, speed: 0, total: 0 });
});

test('bounce-back scoring: last place is the lowest connected player, ties share a place', () => {
  const scores = new Map([['a', 3000], ['gone', 0], ['b', 3000]]);
  const at = new Map([['a', { choice: 0, t: 1 }], ['b', { choice: 0, t: 1 }]]);
  const g = scoreQuestion(scores, ['a', 'b'], at, 0); // 'gone' dropped: a and b are level, so no lead
  assert.deepEqual(g.get('a'), { rank: 300, speed: 470, total: 770 });
  assert.deepEqual(g.get('b'), g.get('a'));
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
  assert.deepEqual(view.gained, { [a.id]: 430, [b.id]: -50 }); // a: rank 300 + speed 500 × e^(−9.5/7); b: wrong at 10 s
  assert.deepEqual(view.scores, { [a.id]: 0, [b.id]: 0 }); // not added until the tally

  clock.t += REVEAL_MS;
  rooms.tick(room);
  view = rooms.publicState(room, '').game!;
  assert.equal(view.step, 'tally');
  assert.deepEqual(view.scores, { [a.id]: 430, [b.id]: -50 });
  // One beat for each player with points to show, then back out.
  assert.equal(room.game!.stepEndsAt - clock.t, 2 * TALLY_EACH_MS + TALLY_END_MS);

  clock.t = room.game!.stepEndsAt;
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
  assert.deepEqual(rooms.publicState(room, '').game!.gained, { [a.id]: 800, [b.id]: 0 });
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
  for (let i = 0; i < 3; i++) { clock.t = room.game!.stepEndsAt; rooms.tick(room); }
  assert.equal(room.phase, 'over');
  assert.equal(rooms.publicState(room, '').game!.scores[a.id], 800);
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

  const nextQuestion = () => { for (let i = 0; i < 3; i++) { clock.t = room.game!.stepEndsAt; rooms.tick(room); } };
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
  rooms.powerPool = ['bomble', 'gloop', 'freeze', 'nibblers'];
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
    assert.equal(view.debuffs[t.to][t.power as Debuff]! >= 1, true);
  }
  assert.deepEqual(view.answers, ['', '', '', '']);
  assert.throws(() => rooms.answer(room, a.id, 0, 0), /Too late/); // nothing to answer during the boxes
});

test('buffs: the doubler and each party add place + speed again, a bet takes what its player made', () => {
  const base = new Map<string, Gain>([
    ['a', { rank: 300, speed: 400, total: 700 }],
    ['b', { rank: 0, speed: -200, total: -200 }],
    ['c', { rank: 250, speed: 100, total: 350 }],
    ['d', { rank: 0, speed: 0, total: 0 }], // didn't answer
  ]);
  const out = withBuffs(base, new Map<string, Buffs>([['b', { doubler: true }], ['d', { bet: 'a' }], ['c', { bet: 'c' }]]),
    2, new Set(['a', 'b', 'c']), new Set(['a', 'c']));
  assert.deepEqual(out.get('a'), { rank: 300, speed: 400, party: [700, 700], total: 2100 });
  assert.deepEqual(out.get('b'), { rank: 0, speed: -200, doubler: -200, party: [-200, -200], total: -800 });
  assert.deepEqual(out.get('c'), { rank: 250, speed: 100, party: [350, 350], bet: 1050, betOn: 'c', total: 2100 });
  assert.deepEqual(out.get('d'), { rank: 0, speed: 0, bet: 2100, betOn: 'a', total: 2100 });
  assert.deepEqual(tallyOrder(Object.fromEntries(out), ['a', 'b', 'c', 'd']), ['a', 'c', 'd', 'b']);
  assert.deepEqual(groupsOf(out.get('c')!), [2, 3]);
  assert.deepEqual(groupsOf(out.get('a')!), [2, 2]);
});

test('random buffs: 50/50 hides two wrong answers, bets stay secret until the reveal, parties need 3 players', () => {
  const clock = { t: 1_000 };
  const rooms = new Rooms(() => clock.t);
  rooms.randomPowers = true;
  rooms.powerPool = ['fifty', 'bet', 'party'];
  const room = rooms.create();
  const ps = ['A', 'B', 'C'].map(n => rooms.join(room.code, n).player);
  for (const p of ps) lockIn(rooms, room, p);
  rooms.start(room, [Q(), Q()]);
  let view = rooms.publicState(room, '').game!;
  assert.equal(view.throws.length, 3);
  for (const t of view.throws) assert.equal(t.from, t.to); // buffs land at the owner's feet: a bet's box doesn't say on whom
  assert.equal(view.fifty, undefined); // not before the answers show
  assert.equal(JSON.stringify(view).includes('betOn'), false);
  while (view.step !== 'question') { clock.t = room.game!.stepEndsAt; rooms.tick(room); view = rooms.publicState(room, '').game!; }
  for (const [, gone] of Object.entries(view.fifty ?? {})) {
    assert.equal(gone.length, 2);
    assert.equal(gone.includes(0), false); // Q()'s right answer is 0
  }
  assert.equal(view.parties, view.throws.filter(t => t.power === 'party').length);
});
