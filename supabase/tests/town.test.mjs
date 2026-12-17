// The rules of the paper town (desktop/ui/js/town/rules.js), and simulated players to check that it keeps giving
// something new. Run: cd supabase/tests && npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { piece as drawn } from '../../desktop/ui/js/town/art.js';
import * as R from '../../desktop/ui/js/town/rules.js';

const LETTERS = {
  H: 'house', T: 'tree', P: 'path', W: 'water', C: 'cafe', L: 'library', M: 'cinema', S: 'square',
  F: 'field', K: 'workshop', G: 'greenhouse', A: 'arcade',
};

/** Builds a sheet from a drawing: one letter a cell, a digit after it for its floors, "." for nothing. */
function draw(...rows) {
  const cells = rows.map((row) => row.match(/[A-Z.][1-4]?/g));
  let sheet = R.create(cells[0].length, rows.length);
  cells.flat().forEach((c, i) => {
    if (c[0] !== '.') for (let n = 0; n < Number(c[1] ?? 1); n++) sheet = R.press(sheet, i, LETTERS[c[0]], `piece ${i}.${n}`);
  });
  return sheet;
}
const tags = (sheet, i) => R.look(sheet)[i]?.tags ?? [];
const has = (sheet, i, name) => assert.ok(tags(sheet, i).includes(name), `${i} should have ${name}, has [${tags(sheet, i)}]`);
const hasNot = (sheet, i, name) => assert.ok(!tags(sheet, i).includes(name), `${i} should not have ${name}`);

/** One example of every reaction: the sheet just before, the press that causes it, and where it shows. */
const EXAMPLES = {
  arch: [draw('H..', '...', '...'), 1, 'house', [0, 1]],
  terrace: [draw('HH.', '...', '...'), 2, 'house', [0, 1, 2]],
  tower: [draw('H..', '...', '...'), 0, 'house', [0]],
  skybridge: [draw('H2H.', '...', '...'), 1, 'house', [0, 1]],
  garden: [draw('.H.', 'H.H', '...'), 7, 'house', [1, 3, 4, 5, 7]],
  street: [draw('HP.', '...', '...'), 2, 'house', [1]],
  tables: [draw('S..', '...', '...'), 1, 'cafe', [0, 1]],
  clock: [draw('H..', 'L..', '...'), 1, 'house', [0, 1, 3]],
  premiere: [draw('P..', '...', '...'), 1, 'cinema', [0, 1]],
  lanterns: [draw('H..', '...', '...'), 1, 'tree', [0, 1]],
  wood: [draw('TT.', '...', '...'), 2, 'tree', [0, 1, 2]],
  bridge: [draw('PW.', '...', '...'), 2, 'path', [1]],
  lake: [draw('WW.', '...', '...'), 2, 'water', [0, 1, 2]],
  lighthouse: [draw('H3..', '...', '...'), 1, 'water', [0]],
  crowd: [draw('H..', '.T.', '...'), 3, 'field', [0, 3, 4]],
  signs: [draw('.PPPP', '.....', '.....'), 0, 'workshop', [0, 1, 2, 3]],
  flowers: [draw('HT.', '...', 'P..'), 3, 'greenhouse', [0, 1, 3, 6]],
  neon: [draw('HT.', '...', 'P..'), 3, 'arcade', [0, 1, 3, 6]],
  market: [draw('HHH..', 'PPPPP', '.....'), 13, 'house', [0, 1, 2, 5, 6, 7, 8, 9, 13]],
  ring: [draw('PPP', 'PHP', 'PP.'), 8, 'path', [0, 1, 2, 3, 5, 6, 7, 8]],
  regatta: [draw('WWW', 'WWW', 'H..'), 6, 'house', [0, 1, 2, 3, 4, 5, 6]],
  cabin: [draw('TTT', 'TTT', 'TT.'), 8, 'tree', [4]],
  fair: [draw('CS.', '.SL', '...'), 7, 'arcade', [0, 1, 4, 5, 7]],
};

test('there are 23 reactions, and an example of each', () => {
  assert.equal(R.REACTIONS.length, 23);
  assert.deepEqual(Object.keys(EXAMPLES).sort(), [...R.REACTIONS].sort());
});

for (const [name, [before, i, kind, where]] of Object.entries(EXAMPLES)) {
  test(`${name}: one press starts it, taking the piece back ends it`, () => {
    const cells = before.cells.map((_, c) => c);
    if (name !== 'bridge') for (const c of cells) hasNot(before, c, name); // water beside a path has its jetty before the bridge
    const after = R.press(before, i, kind, 'new');
    for (const c of cells) (where.includes(c) ? has : hasNot)(after, c, name);
    const undone = { ...after, cells: after.cells.map((c, j) => (j === i ? before.cells[i] : c)) };
    assert.deepEqual(R.look(undone), R.look(before));
    // Put away altogether, the reaction goes too, wherever the piece was needed.
    const gone = R.look(R.remove(after, i));
    assert.ok(!gone[i] || gone[i].k === 'garden');
    if (name !== 'bridge') for (const c of where) assert.ok(!gone[c]?.tags.includes(name), `${c} keeps ${name}`);
  });
}

test('any two buildings side by side share an arch, not only houses', () => {
  for (const row of ['CM.', 'LH.', 'H2C.', 'KG.', 'AH.']) for (const i of [0, 1]) has(draw(row, '...', '...'), i, 'arch');
  for (const row of ['CT.', 'FH.', 'SA.']) hasNot(draw(row, '...', '...'), 0, 'arch');
});

test('details: bridges span up to three squares, woods and lakes get their guest, gardens take shapes', () => {
  const bridge = R.look(draw('PWWWP', '.....', '.....'));
  assert.deepEqual([1, 2, 3].map((i) => bridge[i].bridge), ['ew', 'ew', 'ew']);
  assert.equal(R.look(draw('PWWWWP', '......', '......'))[2].bridge, '');
  assert.equal(R.look(draw('TTT', 'TTT', '...')).filter((v) => v?.deer).length, 1);
  assert.equal(R.look(draw('WW.', 'WW.', '...')).filter((v) => v?.boat).length, 1);
  const ring = draw('.HHH.', 'H...H', '.HHH.');
  for (const i of [6, 7, 8]) has(ring, i, 'garden');
  const street = draw('HPH..', '.P...', '.PPP.');
  for (const i of [1, 6, 11, 12, 13]) has(street, i, 'street');
  hasNot(R.remove(street, 6), 11, 'street');
  hasNot(draw('.HH..', 'H...H', '.HHH.'), 7, 'garden');
  has(R.press(draw('.H.', 'H.H', '.H.'), 4, 'water'), 4, 'garden');
});

test('market street: five in a row with four buildings along it, either way round', () => {
  hasNot(draw('HHHH.', 'PPPP.', '.....'), 5, 'market'); // four long
  hasNot(draw('HHH..', 'PPPPP', '.....'), 5, 'market'); // three buildings
  hasNot(draw('.....H', 'HPPPPP', '.HHT..'), 2, 'market'); // the one at the end isn't along it, nor is a tree
  const down = draw('HPH', '.P.', 'HPC', '.P.', '.P.');
  for (const i of [0, 1, 2, 4, 6, 7, 8, 10, 13]) has(down, i, 'market');
});

test('ring road: it has to close, by its sides, around something', () => {
  hasNot(draw('PPP.', 'PPP.', '....'), 0, 'ring'); // a solid block
  hasNot(draw('.PP', 'P.P', 'PPP'), 1, 'ring'); // two ends that only meet by a corner
  hasNot(draw('PPP', 'P.P', 'P.P'), 0, 'ring');
  const big = draw('PPPPPP', 'P....P', 'P.P..P', 'P....P', 'PPPPPP');
  has(big, 0, 'ring');
  hasNot(big, 14, 'ring'); // a path of its own inside
  const tail = draw('PPP..', 'P.PPP', 'PPP..');
  has(tail, 7, 'ring');
  for (const i of [8, 9]) hasNot(tail, i, 'ring');
});

test('regatta, cabin and fair: one short of it is not it', () => {
  hasNot(draw('WWW', 'WW.', 'H2..'), 0, 'regatta');
  hasNot(draw('WWW', 'WWW', 'H1..'), 0, 'regatta');
  const wood = R.look(draw('TTT', 'TTT', 'TT.'));
  assert.deepEqual([wood.filter((v) => v?.cabin).length, wood.filter((v) => v?.deer).length], [0, 1]);
  const deep = R.look(draw('TTT', 'TTT', 'TTT'));
  assert.deepEqual([deep.filter((v) => v?.cabin).length, deep.filter((v) => v?.deer).length], [1, 0]);
  hasNot(draw('CS.', '.SC', '.L.'), 1, 'fair'); // two different ones
  hasNot(draw('CS.', '.SL', '.H.'), 1, 'fair'); // a house is no landmark
});

test('a press builds up, then changes the look, and never shrinks a piece', () => {
  for (const kind of R.KINDS) {
    let sheet = R.create(3, 3), floors = 0;
    for (let p = 0; p < 12; p++) {
      const next = R.press(sheet, 4, kind, `piece ${p}`);
      assert.notDeepEqual(next.cells[4], sheet.cells[4], 'every press does something');
      assert.ok(next.cells[4].n >= floors);
      floors = next.cells[4].n;
      sheet = next;
    }
    assert.equal(floors, R.FLOORS[kind]);
  }
});

test('pure: nothing is changed in place, the same input gives the same town', () => {
  const sheet = draw('HTPF', 'WCLK', 'MS.G', 'A...');
  const copy = structuredClone(sheet);
  R.press(sheet, 0, 'house'); R.remove(sheet, 1); R.look(sheet);
  assert.deepEqual(sheet, copy);
  assert.deepEqual(R.look(sheet), R.look(copy));
  assert.equal(R.press(sheet, 99, 'house'), sheet);
  assert.equal(R.press(sheet, 0, 'castle'), sheet);
  assert.equal(R.remove(sheet, 13), sheet);
});

test('changes are listed from the pressed cell outwards', () => {
  const before = draw('HH.HH', '.....', '.....');
  const after = R.press(before, 2, 'house');
  const list = R.changes(R.look(before), R.look(after), 5, 2);
  assert.deepEqual(list.map((c) => c.i), [2, 1, 3, 0, 4]);
  assert.ok(list.every((c) => c.gained.includes('terrace')));
});

// ---------------------------------------------------------------- earned pieces and the tray

const DAY = 86400;
const T0 = 1765540000;
const piece = (id, n = 0, kind = 'food') => ({
  id: `idea:${id}`, ts: T0 + n * DAY, kind, title: `The ${id}`, day: new Date((T0 + n * DAY) * 1000).toISOString().slice(0, 10) });
/** A town that has earned one of each landmark, and a second café. */
const rich = () => R.addEarned(R.newTown(5, 4), [
  ...Object.keys(R.LANDMARKS).map((kind, n) => piece(kind, n, kind)), piece('pasta', 20)]);
const counts = (town) => Object.fromEntries(Object.entries(R.tray(town)).filter(([, l]) => l.length).map(([k, l]) => [k, l.length]));

test('each kind of activity gives its own landmark, and free pieces never run out', () => {
  assert.deepEqual(counts(R.newTown(5, 4)), {});
  assert.deepEqual(counts(rich()), { cafe: 2, library: 1, cinema: 1, square: 1, field: 1, workshop: 1, greenhouse: 1, arcade: 1 });
  let town = R.newTown(5, 4);
  for (let i = 0; i < 20; i++) town = R.place(town, 0, i, R.FREE[i % 4]);
  assert.equal(town.sheets[0].cells.filter(Boolean).length, 20);
  assert.equal(R.place(town, 0, 0, 'cafe'), town, 'nothing was earned');
});

test('every landmark takes its pieces from the tray and gives them all back when put away', () => {
  for (const [kind, landmark] of Object.entries(R.LANDMARKS)) {
    const start = R.addEarned(R.newTown(3, 3), [piece('a', 0, kind), piece('b', 1, kind), piece('c', 2, kind)]);
    let town = start;
    for (let n = 1; n <= R.FLOORS[landmark]; n++) {
      town = R.place(town, 0, 4, landmark);
      assert.equal(R.tray(town)[landmark].length, 3 - n);
    }
    const looked = R.place(town, 0, 4, landmark);
    assert.equal(looked.sheets[0].cells[4].v, 1, 'another look');
    assert.equal(R.tray(looked)[landmark].length, 3 - R.FLOORS[landmark], 'which costs nothing');
    assert.deepEqual(R.tray(R.putAway(looked, 0, 4)), R.tray(start));
    assert.deepEqual(R.tray(R.place(looked, 0, 4, 'tree')), R.tray(start), 'and so does a tree in its place');
  }
});

test('the newest piece is placed first, or the one asked for, and it remembers where it comes from', () => {
  const town = rich();
  const key = R.pieceKey(piece('pasta', 20));
  assert.deepEqual(R.place(town, 0, 0, 'cafe').sheets[0].cells[0], { k: 'cafe', n: 1, v: 0, from: [key] });
  const first = R.pieceKey(piece('food', 0));
  assert.deepEqual(R.place(town, 0, 0, 'cafe', first).sheets[0].cells[0].from, [first]);
  assert.equal(R.place(town, 0, 0, 'cafe', 'idea:none|1'), town);
  assert.equal(R.place(town, 3, 0, 'house'), town, 'no such sheet');
});

test('earned only grows: nothing counts twice, and nothing is taken back', () => {
  const town = R.addEarned(R.newTown(5, 4), [piece('pasta', 0)]);
  assert.equal(town.dayOne, true);
  assert.equal(R.addEarned(town, [piece('pasta', 0)]), town, 'the same activity again');
  assert.equal(R.addEarned(town, []), town, 'a history that forgot it');
  const earlier = { ...piece('pasta', 0), ts: T0 - 3600 };
  assert.equal(R.addEarned(town, [earlier, piece('pasta', 0)]), town, 'an earlier one of that day, confirmed later');
  const placed = R.place(town, 0, 0, 'cafe');
  const more = R.addEarned(placed, [piece('pasta', 1), piece('soup', 0)]);
  assert.equal(more.earned.length, 3);
  assert.deepEqual(more.sheets, placed.sheets);
  assert.equal(R.addEarned(town, [{ ...piece('x', 3), kind: 'castle' }, { id: 'y' }, null].filter(Boolean)), town);
});

test('undo puts back only the squares of one stroke, and never uses a piece twice', () => {
  const earned = [{ id: 'a', ts: 1, kind: 'food', title: 'A', day: '2026-12-01' }];
  const start = R.place(R.addEarned(R.newTown(5, 4), earned), 0, 0, 'cafe');
  const cafe = start.sheets[0].cells[0];
  const away = R.putAway(R.place(start, 0, 7, 'house'), 0, 0);
  const back = R.putBack(away, 0, [[0, cafe]]);
  assert.deepEqual(back.sheets[0].cells[0], cafe);
  assert.equal(back.sheets[0].cells[7].k, 'house', 'a square outside the stroke stays as it is');
  assert.equal(R.load(R.save(back)).state, 'ok');
  // Meanwhile the café went somewhere else: undo must not make a second one out of the same activity.
  const moved = R.putBack(R.place(away, 0, 9, 'cafe'), 0, [[0, cafe]]);
  assert.equal(moved.sheets[0].cells[0], null);
  assert.equal(R.load(R.save(moved)).state, 'ok');
  // A drag over several squares, and a café taken out and put back in the same stroke.
  assert.deepEqual(R.putBack(R.putAway(back, 0, 7), 0, [[0, cafe], [7, { k: 'house', n: 1, v: 0 }]]).sheets, back.sheets);
  assert.equal(R.putBack(back, 0, []), back);
  const newer = { ...back, newer: true };
  assert.equal(R.putBack(newer, 0, [[0, null]]), newer);
});

test('every piece can be drawn in every state, with numbers and fixed names only', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let town = 0; town < 60; town++) {
    let sheet = R.create(9, 7);
    for (let n = 0; n < 160; n++) sheet = R.press(sheet, Math.floor(rnd() * 63), R.KINDS[Math.floor(rnd() * 12)], 'SECRET');
    for (const view of R.look(sheet)) {
      const { ground, shadow, stand } = drawn(view);
      assert.doesNotMatch(ground + shadow + stand, /NaN|undefined|SECRET|style=|on\w+=/);
      if (view) assert.ok(ground + stand, view.k);
    }
  }
});

test('the reactions seen are kept once each', () => {
  const town = R.addFound(R.newTown(5, 4), ['arch', 'arch', 'unicorn']);
  assert.deepEqual(town.found, ['arch']);
  assert.equal(R.addFound(town, ['arch']), town);
});

// ---------------------------------------------------------------- the file

/** Small repeatable random numbers. */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('whatever is placed and put away, the town is read back the same', () => {
  const rnd = random(5);
  const kinds = Object.keys(R.LANDMARKS);
  let town = R.addEarned(R.newTown(5, 4), Array.from({ length: 60 }, (_, n) => piece(`a${n}`, n, kinds[n % 8])));
  for (let p = 0; p < 1500; p++) {
    const i = Math.floor(rnd() * 20);
    town = rnd() < 0.2 ? R.putAway(town, 0, i) : R.place(town, 0, i, R.KINDS[Math.floor(rnd() * 12)]);
    assert.deepEqual(R.load(R.save(town)), { state: 'ok', town });
    const standing = town.sheets[0].cells.flatMap((c) => c?.from ?? []).length;
    assert.equal(standing + Object.values(R.tray(town)).flat().length, 60, 'no piece is lost or doubled');
  }
});

test('the file is the one of the plan', () => {
  let town = R.addEarned(R.newTown(3, 3), [piece('pasta')]);
  town = R.addFound(R.place(R.place(town, 0, 1, 'house'), 0, 2, 'cafe'), ['arch']);
  assert.deepEqual(JSON.parse(R.save(town)), {
    version: 1, dayOne: true,
    earned: [{ id: 'idea:pasta', ts: T0, kind: 'food', title: 'The pasta', day: '2025-12-12' }],
    found: ['arch'],
    sheets: [{ w: 3, h: 3, cells: [0, ['house', 1, 0], ['cafe', 1, 0, [`idea:pasta|${T0}`]], 0, 0, 0, 0, 0, 0] }],
  });
});

test('a damaged file is refused whole, wherever it is cut', () => {
  let town = rich();
  town = R.place(R.place(town, 0, 0, 'cafe'), 0, 1, 'house');
  const text = R.save(town);
  for (let cut = 0; cut < text.length; cut++) assert.equal(R.load(text.slice(0, cut)).state, 'damaged', `cut at ${cut}`);
  const spoil = (change) => { const file = JSON.parse(text); change(file); return JSON.stringify(file); };
  const bad = [
    'null', '[]', '{}', '"town"', '{"rules":1,"w":3,"h":3,"cells":[]}',
    spoil((f) => { f.version = 0; }), spoil((f) => { f.version = '1'; }), spoil((f) => { delete f.dayOne; }),
    spoil((f) => { f.sheets = []; }), spoil((f) => { f.sheets[0].w = 300; }), spoil((f) => { f.sheets[0].cells.pop(); }),
    spoil((f) => { f.sheets = Array(13).fill(f.sheets[0]); }),
    spoil((f) => { f.sheets[0].cells[1] = ['house', 9, 0]; }), spoil((f) => { f.sheets[0].cells[1] = ['castle', 1, 0]; }),
    spoil((f) => { f.sheets[0].cells[1] = null; }), spoil((f) => { f.sheets[0].cells[1] = ['house', 1, 3]; }),
    spoil((f) => { f.sheets[0].cells[0].pop(); }), // a café that comes from nowhere
    spoil((f) => { f.sheets[0].cells[0][1] = 2; }), // two floors, one piece
    spoil((f) => { f.sheets[0].cells[2] = f.sheets[0].cells[0]; }), // the same piece twice
    spoil((f) => { f.sheets[0].cells[0][0] = 'library'; }), // a library made of a meal
    spoil((f) => { f.earned = f.earned.slice(0, -1); }), spoil((f) => { f.earned.push(f.earned[0]); }),
    spoil((f) => { f.earned[0].kind = 'castle'; }), spoil((f) => { f.earned[0].ts = 'now'; }), spoil((f) => { delete f.earned[0].day; }),
  ];
  for (const file of bad) assert.deepEqual(R.load(file), { state: 'damaged', town: null }, file.slice(0, 80));
  assert.deepEqual(R.load(spoil((f) => { f.found = ['arch', 'a reaction that was dropped']; })).town.found, ['arch']);
});

test('a town from a newer freetime opens to look at, and can never be changed or written', () => {
  const file = JSON.parse(R.save(R.place(R.place(rich(), 0, 0, 'cafe'), 0, 1, 'house')));
  file.version = R.VERSION + 1;
  file.weather = 'snow';
  file.sheets[0].cells[2] = ['castle', 7, 0];
  const { state, town } = R.load(JSON.stringify(file));
  assert.equal(state, 'newer');
  assert.deepEqual(town.sheets[0].cells.slice(0, 3).map((c) => c?.k), ['cafe', 'house', undefined]);
  assert.equal(R.look(town.sheets[0]).length, 20);
  assert.equal(R.place(town, 0, 5, 'house'), town);
  assert.equal(R.putAway(town, 0, 0), town);
  assert.equal(R.addEarned(town, [piece('new', 50)]), town);
  assert.equal(R.addFound(town, ['ring']), town);
  assert.throws(() => R.save(town), /newer/);
  assert.deepEqual(R.load(`{"version":${R.VERSION + 1},"pages":[]}`), { state: 'newer', town: null });
});

test('an older file is brought up one step at a time, and not at all if a step is missing', () => {
  const steps = { 1: (f) => ({ ...f, a: 1 }), 2: (f) => ({ ...f, b: f.a + 1 }) };
  assert.deepEqual(R.upgrade({ version: 1 }, steps, 3), { version: 3, a: 1, b: 2 });
  assert.deepEqual(R.upgrade({ version: 3 }, steps, 3), { version: 3 });
  assert.equal(R.upgrade({ version: 1 }, { 2: steps[2] }, 3), null);
  assert.deepEqual(Object.keys(R.UPGRADES).map(Number), Array.from({ length: R.VERSION - 1 }, (_, i) => i + 1), 'a step for each version');
});

test('a very long history stays within the size, losing only its oldest titles', () => {
  const many = (n, title) => Array.from({ length: n }, (_, i) => ({ ...piece(`long-activity-${i}`, i % 3000), title }));
  let town = R.addEarned(R.newTown(5, 4), many(6000, 'Pasta'));
  town = R.place(town, 0, 0, 'cafe');
  const { town: back } = R.load(R.save(town));
  assert.equal(back.earned.length, 6000);
  assert.ok(back.earned.filter((p) => p.title).length <= R.TITLED_MAX);
  assert.deepEqual(back.sheets, town.sheets);
  assert.equal(R.addEarned(back, town.earned), back, 'a piece without its title is still the same piece');

  const text = R.save(R.addEarned(R.newTown(5, 4), many(5000, 'é'.repeat(200))));
  assert.ok(new TextEncoder().encode(text).length <= R.SIZE_MAX);
  const newest = R.load(text).town.earned.filter((p) => p.title);
  assert.ok(newest.length > 0 && Math.min(...newest.map((p) => p.ts)) > T0 + 1000 * DAY);
});

// ---------------------------------------------------------------- the simulated player

/**
 * The player the targets of docs/paper-town-plan.md were measured with: builds against what is there, keeps a piece
 * for a while, now and then presses something already placed. Not to be changed to make a target pass.
 */
function play(w, h, kinds, sessions, presses = 120) {
  const s = { answers: 0, big: 0, fresh: [0, 0, 0, 0], seen: {} };
  for (let n = 0; n < sessions; n++) {
    const rnd = random(n * 31 + 7);
    const any = (list) => list[Math.floor(rnd() * list.length)];
    const spot = (cells) => {
      const full = cells.flatMap((c, i) => (c ? [i] : []));
      if (!full.length) return 4 * w + (w >> 1);
      if (rnd() < 0.12) return any(full);
      const edge = cells.flatMap((c, i) => (
        !c && ((i % w && cells[i - 1]) || (i % w < w - 1 && cells[i + 1]) || cells[i - w] || cells[i + w]) ? [i] : []));
      return edge.length ? any(edge) : full[0];
    };
    let sheet = R.create(w, h), view = R.look(sheet), kind = null;
    const seen = new Set(), fresh = [0, 0, 0, 0];
    for (let p = 0; p < presses; p++) {
      if (!kind || rnd() > 0.6) kind = any(kinds);
      const i = spot(sheet.cells);
      sheet = R.press(sheet, i, kind, 'piece');
      const after = R.look(sheet);
      const list = R.changes(view, after, w, i);
      view = after;
      const others = list.filter((c) => c.i !== i).length;
      if (others) s.answers++;
      if (others >= 3) s.big++;
      for (const g of list.flatMap((c) => c.gained)) {
        if (!seen.has(g)) fresh[Math.floor(p / 30)] = 1;
        seen.add(g);
      }
    }
    fresh.forEach((f, q) => { s.fresh[q] += f / sessions; });
    for (const g of seen) s.seen[g] = (s.seen[g] ?? 0) + 1;
  }
  s.answers /= sessions * presses;
  s.big /= sessions * presses;
  return s;
}

const pc = (v) => `${(v * 100).toFixed(1)}%`;
const told = (s) => `neighbours answer ${pc(s.answers)}, three squares or more ${pc(s.big)}, something new in presses `
  + `1-30 ${pc(s.fresh[0])}, 31-60 ${pc(s.fresh[1])}, 61-90 ${pc(s.fresh[2])}, 91-120 ${pc(s.fresh[3])}`;

const everything = {};
for (const [w, h] of [[14, 8], [7, 15]]) {
  test(`simulated players with all twelve kinds, ${w} x ${h}: the targets of the plan`, (t) => {
    const s = play(w, h, R.KINDS, 400);
    t.diagnostic(told(s));
    Object.assign(everything, s.seen);
    assert.ok(s.fresh[2] >= 0.85, `something new in presses 61 to 90: ${pc(s.fresh[2])} of sessions`);
    assert.ok(s.big >= 0.2, `three squares or more: ${pc(s.big)} of presses`);
  });
}

// With the free pieces alone the targets are not met (docs/paper-town-plan.md, section 3). The numbers are printed,
// and held to what they are today so that they don't get worse unnoticed.
test('simulated players with the four free kinds only: short of the targets, but not thinner than before', (t) => {
  const s = play(14, 8, R.FREE, 400);
  t.diagnostic(told(s));
  for (const r of Object.keys(s.seen)) everything[r] = (everything[r] ?? 0) + s.seen[r];
  assert.ok(s.fresh[2] >= 0.6 && s.big >= 0.15, told(s));
});

test('no reaction is too hard: the simulated players find every one', () => {
  assert.deepEqual(R.REACTIONS.filter((r) => !everything[r]), []);
});
