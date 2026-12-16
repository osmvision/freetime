// The rules of Ticket Tower (desktop/ui/js/tower/logic.js), and a simulated player to check that a round lasts as
// long as it should. Run: cd supabase/tests && npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as tower from '../../desktop/ui/js/tower/logic.js';

const { ARRIVAL_TICKS, GROWTH, MAX_PRESSES, MAX_WIDTH, PERFECT, REACH, ROUND_TICKS, STREAK, newTower, simulate, step } = tower;

const top = (s) => s.tickets[s.height];
const offset = (s) => Math.abs(s.slide.x - top(s).x);

/** Steps until `when(state)` is true, then drops. Returns the events of the drop. */
function dropWhen(s, when) {
  for (let i = 0; i < 2000; i++) {
    if (s.ended) return [];
    if (s.slide.age >= ARRIVAL_TICKS && when(s)) return step(s, true);
    step(s, false);
  }
  throw new Error('That moment never came.');
}
const dropPerfect = (s) => dropWhen(s, () => offset(s) <= PERFECT);

/** Small repeatable random numbers for the simulated player. */
function luck(seed) {
  let n = seed;
  const next = () => {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
    return (n + 1) / 0x80000001;
  };
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** Plays a round like a person: sees the ticket for a third of a second, aims, and misses the moment by about `ms`. */
function person(seed, ms, random, pace) {
  const s = newTower(seed, pace);
  const presses = [];
  while (!s.ended) {
    const ahead = structuredClone(s);
    let wait = 0;
    while (!ahead.ended && (wait < 20 || offset(ahead) > ahead.slide.speed / 2 + 1)) {
      step(ahead, false);
      wait++;
    }
    const at = s.tick + Math.max(ARRIVAL_TICKS, Math.round(wait + (random() * ms * 60) / 1000));
    while (!s.ended && s.tick < at) step(s, false);
    if (!s.ended) {
      presses.push(s.tick);
      step(s, true);
    }
  }
  return { state: s, presses };
}

/** The results of many rounds of one kind of player. */
function rounds(ms, count = 120) {
  const random = luck(ms + 1);
  const all = Array.from({ length: count }, (_, i) => person(Math.imul(i, 2654435761) >>> 0, ms, random).state);
  const seconds = all.map((s) => s.tick / 60).sort((a, b) => a - b);
  return { median: seconds[count / 2], finished: all.filter((s) => s.ended === 'time').length / count };
}

test('the contract with duels and with the server', () => {
  assert.equal(tower.RULES_VERSION, 1);
  assert.equal(tower.TICKS_PER_SECOND, 60);
  assert.equal(ROUND_TICKS, 3600);
  assert.equal(MAX_PRESSES, 200);
  assert.ok(ROUND_TICKS / ARRIVAL_TICKS <= MAX_PRESSES, 'no real round can hold too many presses');
});

test('these rounds never change: if one does, RULES_VERSION must go up', () => {
  const pinned = [
    [7, [
      85, 165, 236, 305, 379, 457, 530, 593, 670, 745, 799, 868, 936, 997, 1057, 1124, 1192, 1249, 1306,
      1368, 1431,
    ], { score: 28, height: 20, perfects: 8, ended: 'miss', ticks: 1432 }],
    [20261216, [
      74, 154, 222, 301, 367, 447, 519, 590, 665, 730, 797, 862, 926, 992, 1065, 1126, 1194, 1255, 1310,
      1371, 1428, 1489, 1551, 1615, 1675, 1734, 1790, 1850, 1912, 1967, 2024, 2074, 2129, 2174, 2237, 2295,
      2337, 2380, 2443,
    ], { score: 60, height: 38, perfects: 22, ended: 'miss', ticks: 2444 }],
    [4294967295, [
      85, 165, 239, 308, 375, 453, 520, 592, 667, 729, 794, 862, 934, 1000, 1058, 1121, 1181, 1237, 1305,
      1367, 1427, 1489, 1545, 1609, 1662, 1719, 1784, 1844, 1904, 1960, 2022, 2074, 2128, 2180, 2241, 2297,
      2357, 2409, 2465, 2516, 2565, 2618, 2677, 2733, 2781, 2839, 2895, 2944, 2994, 3046, 3099, 3152, 3203,
      3259, 3312, 3359, 3417, 3467, 3518, 3563,
    ], { score: 112, height: 60, perfects: 52, ended: 'time', ticks: 3600 }],
  ];
  for (const [seed, presses, result] of pinned) assert.deepEqual(simulate(seed, presses), result);
});

test('a live round and its replay agree, and so do two replays', () => {
  const random = luck(5);
  for (const seed of [0, 1, 99, 4294967295]) {
    for (const ms of [15, 45, 90]) {
      const { state: s, presses } = person(seed, ms, random);
      const result = { score: s.score, height: s.height, perfects: s.perfects, ended: s.ended, ticks: s.tick };
      assert.deepEqual(simulate(seed, presses), result);
      assert.deepEqual(simulate(seed, presses), result);
      assert.equal(s.score, s.height + s.perfects, 'one point a ticket, two when it is perfect');
    }
  }
});

test('a round without a press lasts one minute and builds nothing', () => {
  assert.deepEqual(simulate(3, []), { score: 0, height: 0, perfects: 0, ended: 'time', ticks: ROUND_TICKS });
});

test('a seed or presses that are not a possible round throw', () => {
  for (const seed of [-1, 4294967296, 1.5, NaN, Infinity, '7', null, undefined, {}]) {
    assert.throws(() => newTower(seed), RangeError, `seed ${seed}`);
    assert.throws(() => simulate(seed, []), RangeError);
  }
  for (const presses of [undefined, null, '85', { length: 1, 0: 85 }, new Set([85])]) assert.throws(() => simulate(7, presses), TypeError);
  for (const presses of [[-1], [3600], [85.5], ['85'], [null], [NaN], [85, 85], [165, 85], new Array(2)]) {
    assert.throws(() => simulate(7, presses), RangeError, JSON.stringify(presses));
  }
  assert.throws(() => simulate(7, Array.from({ length: MAX_PRESSES + 1 }, (_, i) => i)), /Too many/);
  for (const pace of [0, 24, 101, 60.5, '60', NaN]) assert.throws(() => newTower(7, pace), RangeError);
});

test('a press after the end throws', () => {
  // Dropped as soon as it can be, at the edge of the field: beside the tower.
  const s = newTower(7);
  const miss = dropWhen(s, () => offset(s) >= s.slide.w);
  assert.deepEqual(miss.map((e) => e.type), ['miss', 'end']);
  const at = miss[0].tick;
  assert.deepEqual(simulate(7, [at]), { score: 0, height: 0, perfects: 0, ended: 'miss', ticks: at + 1 });
  assert.throws(() => simulate(7, [at, at + 1]), /after the end/);
  assert.deepEqual(step(s, true), [], 'and a finished round stays as it is');
  assert.equal(s.tick, at + 1);
});

test('a press while the ticket arrives does nothing', () => {
  const s = newTower(7);
  for (let i = 0; i < ARRIVAL_TICKS; i++) assert.deepEqual(step(s, true), []);
  assert.equal(s.ended, null);
  assert.deepEqual(simulate(7, [0, 5, 17]), simulate(7, []));
  // A double press on a good drop costs nothing either.
  dropPerfect(s);
  step(s, true);
  assert.equal(s.height, 1);
  assert.equal(s.ended, null);
});

test('a perfect drop snaps into place and tears nothing', () => {
  const s = newTower(11);
  const before = { ...top(s) };
  const [land] = dropWhen(s, () => offset(s) <= PERFECT && offset(s) > 0);
  assert.equal(land.type, 'land');
  assert.ok(land.perfect);
  assert.equal(land.points, 2);
  assert.equal(land.cut, null);
  assert.deepEqual({ ...top(s) }, { x: before.x, w: before.w, perfect: true });
});

test('what hangs over is torn off, on the right side, and the next ticket is narrower', () => {
  for (const wanted of [-1, 1]) {
    const s = newTower(11);
    const before = { ...top(s) };
    const [land] = dropWhen(s, () => offset(s) > 600 && offset(s) < 1500 && Math.sign(s.slide.x - top(s).x) === wanted);
    const now = top(s);
    assert.equal(land.perfect, false);
    assert.equal(land.points, 1);
    assert.equal(land.streak, 0);
    assert.equal(land.cut.side, wanted);
    assert.equal(now.w + land.cut.w, before.w, 'no paper appears or disappears');
    assert.ok(now.x >= before.x && now.x + now.w <= before.x + before.w, 'what stays rests on the ticket below');
    assert.equal(wanted > 0 ? now.x + now.w : land.cut.x + land.cut.w, wanted > 0 ? land.cut.x : now.x, 'the pieces touch');
    assert.equal(s.slide.w, now.w);
  }
});

test('five perfect drops in a row make the ticket wider, up to a limit', () => {
  const s = newTower(21);
  dropWhen(s, () => offset(s) > 1000 && offset(s) < 1400);
  const narrow = top(s).w;
  for (let i = 1; i < STREAK; i++) assert.equal(dropPerfect(s)[0].grew, 0);
  assert.equal(dropPerfect(s)[0].grew, GROWTH);
  assert.equal(top(s).w, narrow + GROWTH);
  while (!s.ended) {
    dropPerfect(s);
    assert.ok(top(s).w <= MAX_WIDTH);
    assert.ok(top(s).x >= -MAX_WIDTH / 2 && top(s).x + top(s).w <= MAX_WIDTH / 2);
  }
  assert.equal(top(s).w, MAX_WIDTH);
});

test('a long perfect round: whole numbers only, always in the field, and it ends on time', () => {
  const s = newTower(4294967295);
  const presses = [];
  let end;
  while (!s.ended) {
    const tick = s.tick;
    const press = s.slide.age >= ARRIVAL_TICKS && offset(s) <= PERFECT;
    const events = step(s, press);
    if (press) presses.push(tick);
    end = events.at(-1) || end;
    if (s.slide) {
      for (const n of [s.slide.x, s.slide.w, s.slide.speed, top(s).x, top(s).w]) assert.ok(Number.isInteger(n));
      assert.ok(Math.abs(s.slide.x + s.slide.w / 2) <= REACH + 1);
    }
  }
  assert.deepEqual(end, { type: 'end', tick: ROUND_TICKS - 1, ended: 'time' });
  assert.equal(s.perfects, s.height);
  assert.ok(s.height > 50 && presses.length <= MAX_PRESSES);
  assert.deepEqual(simulate(s.seed, presses), { score: s.score, height: s.height, perfects: s.perfects, ended: 'time', ticks: ROUND_TICKS });
});

/** The slide of every ticket of a seed, whatever the player does: here, a perfect one. */
function tickets(seed) {
  const s = newTower(seed);
  const all = [];
  while (!s.ended) {
    if (s.slide.age === 0) all.push({ side: Math.sign(s.slide.x), speed: s.slide.speed });
    step(s, s.slide.age >= ARRIVAL_TICKS && offset(s) <= PERFECT);
  }
  return all;
}

test('speed rises smoothly, by about half over a full minute', () => {
  const all = tickets(8).map((t) => t.speed);
  const fours = [];
  for (let i = 0; i + 4 <= all.length; i += 4) fours.push((all[i] + all[i + 1] + all[i + 2] + all[i + 3]) / 4);
  for (let i = 1; i < fours.length; i++) {
    assert.ok(fours[i] > fours[i - 1], 'always a little faster');
    assert.ok(fours[i] < fours[i - 1] * 1.1, 'never a jump');
  }
  assert.ok(fours.at(-1) > 1.4 * fours[0] && fours.at(-1) < 1.8 * fours[0]);
});

test('the seed changes the sides, the speeds and the width, and the presses do not', () => {
  const games = Array.from({ length: 30 }, (_, seed) => JSON.stringify(tickets(seed)));
  assert.equal(new Set(games).size, 30, 'thirty seeds, thirty rounds');
  assert.ok(new Set(Array.from({ length: 30 }, (_, seed) => newTower(seed).tickets[0].w)).size > 2);
  for (let seed = 0; seed < 30; seed++) {
    const all = tickets(seed);
    for (let i = 0; i + 4 <= all.length; i += 4) {
      assert.equal(all.slice(i, i + 4).reduce((n, t) => n + t.side, 0), 0, 'two from each side in every four');
    }
  }
  // Two players of one seed meet the same tickets, however they drop them.
  const a = newTower(5);
  const b = newTower(5);
  for (let i = 0; i < 6; i++) {
    assert.deepEqual([Math.sign(a.slide.x), a.slide.speed], [Math.sign(b.slide.x), b.slide.speed]);
    dropPerfect(a);
    dropWhen(b, () => offset(b) > 200 && offset(b) < 500);
  }
});

test('the slower pace is slower, and keeps the rest of the round', () => {
  const fast = newTower(5);
  const slow = newTower(5, 60);
  assert.ok(Math.abs(slow.slide.speed - 0.6 * fast.slide.speed) <= 1);
  assert.equal(slow.tickets[0].w, fast.tickets[0].w);
  const random = luck(2);
  const mean = (pace) => Array.from({ length: 60 }, (_, i) => person(i, 60, random, pace).state.tick).reduce((a, b) => a + b) / 60;
  assert.ok(mean(60) > 1.5 * mean(100), 'and it lasts much longer');
});

test('a beginner lasts 15 to 25 seconds, and a good player usually plays the whole minute', () => {
  for (const ms of [60, 70, 80]) {
    const { median } = rounds(ms);
    assert.ok(median >= 15 && median <= 25, `off by ${ms} ms: ${median.toFixed(1)} s`);
  }
  const middle = rounds(35).median;
  assert.ok(middle > 25 && middle < 60, `in between: ${middle.toFixed(1)} s`);
  for (const ms of [12, 20]) assert.ok(rounds(ms).finished > 0.8, `off by ${ms} ms`);
});

test('no seed is much easier than another', () => {
  const random = luck(77);
  const means = Array.from({ length: 24 }, (_, seed) => {
    let sum = 0;
    for (let i = 0; i < 60; i++) sum += person(seed * 1013, 35, random).state.score;
    return sum / 60;
  });
  const mean = means.reduce((a, b) => a + b) / means.length;
  for (const m of means) assert.ok(Math.abs(m - mean) < 0.2 * mean, `${m.toFixed(1)} for a mean of ${mean.toFixed(1)}`);
});
