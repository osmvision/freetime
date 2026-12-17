// Opening and saving the paper town (desktop/ui/js/town/store.js), as the desktop app does it: this stands in for the
// commands of core/src/town.rs, which has its own tests. The browser's storage is tested in e2e/tests/town.spec.js.
// Run: cd supabase/tests && npm test
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import * as R from '../../desktop/ui/js/town/rules.js';

/** The data folder: the same promises as the real commands, and ways to go wrong. */
const disk = { town: null, backup: null, aside: [], earned: [], asked: [], before: null, fail: null };
const commands = {
  read_town: () => ({ town: disk.town, backup: disk.backup }),
  write_town({ base, text }) {
    disk.before?.(); // another window, just before this one
    if (disk.fail) throw new Error(disk.fail);
    if (disk.town !== base) return false;
    if (disk.town !== null) disk.backup = disk.town;
    disk.town = text;
    return true;
  },
  set_town_aside({ text }) {
    if (disk.town !== text) return false;
    disk.aside.push(text);
    disk.town = null;
    return true;
  },
  town_earned({ dayOne }) {
    disk.asked.push(dayOne);
    if (disk.earned === null) throw new Error('offline');
    return disk.earned;
  },
};
globalThis.window = { __TAURI__: { core: { invoke: async (cmd, args) => commands[cmd](args) }, event: {} } };
const { changeTown, openTown } = await import('../../desktop/ui/js/town/store.js');

const meal = (n) => ({ id: `idea:meal-${n}`, ts: 1765540000 + n * 86400, kind: 'food', title: `Meal ${n}`, day: new Date((1765540000 + n * 86400) * 1000).toISOString().slice(0, 10) });
const onDisk = () => R.load(disk.town).town;
const press = (i, kind) => changeTown((town) => R.place(town, 0, i, kind));

beforeEach(() => Object.assign(disk, { town: null, backup: null, aside: [], earned: [], asked: [], before: null, fail: null }));

test('a first town is empty, with the pieces of the past waiting in the tray', async () => {
  disk.earned = [meal(1), meal(2)];
  const { state, town, counted } = await openTown(7, 15);
  assert.deepEqual([state, counted, town.sheets[0].w, town.sheets[0].h], ['new', true, 7, 15]);
  assert.equal(town.sheets[0].cells.filter(Boolean).length, 0);
  assert.equal(R.tray(town).cafe.length, 2);
  assert.deepEqual(onDisk(), town);
  assert.equal((await openTown()).state, 'ok');
  assert.deepEqual(disk.asked, [true, false], 'the old ones count once');
});

test('offline the town opens all the same, and the past still counts the next time', async () => {
  disk.earned = null;
  const first = await openTown();
  assert.deepEqual([first.state, first.counted], ['new', false]);
  await press(3, 'house');
  disk.earned = [meal(1)];
  const { town } = await openTown();
  assert.deepEqual(disk.asked, [true, true]);
  assert.deepEqual([town.sheets[0].cells[3].k, R.tray(town).cafe.length], ['house', 1]);
});

test('every press is saved before it is shown, and one that cannot be saved is not shown', async () => {
  await openTown();
  const town = await press(0, 'house');
  assert.deepEqual(onDisk(), town);
  const kept = disk.town;
  disk.fail = 'disk full';
  await assert.rejects(press(1, 'house'), /disk full/);
  assert.equal(disk.town, kept);
  disk.fail = null;
  assert.deepEqual((await press(1, 'house')).sheets[0].cells.slice(0, 2).map((c) => c.n), [1, 1]);
});

test('presses faster than the disk all arrive, in order', async () => {
  await openTown();
  await Promise.all([0, 1, 2, 2, 3].map((i) => press(i, 'house')));
  assert.deepEqual(onDisk().sheets[0].cells.slice(0, 4).map((c) => c.n), [1, 1, 2, 1]);
});

test('two windows: neither loses what the other placed', async () => {
  disk.earned = [meal(1)];
  await openTown();
  disk.before = () => {
    disk.before = null;
    disk.town = R.save(R.place(R.place(onDisk(), 0, 5, 'tree'), 0, 6, 'cafe'));
  };
  const town = await press(0, 'house');
  assert.deepEqual([0, 5, 6].map((i) => town.sheets[0].cells[i].k), ['house', 'tree', 'cafe']);
  assert.deepEqual(onDisk(), town);
  assert.equal(R.tray(town).cafe.length, 0, 'and the café is not placed twice');
});

test('a placed piece stays when the answer changes, and when the history forgets it after 500 others', async () => {
  disk.earned = [meal(0)];
  await openTown();
  await press(0, 'cafe');
  disk.earned = []; // "didn't do it", afterwards
  assert.equal((await openTown()).town.sheets[0].cells[0].k, 'cafe');
  for (let n = 0; n <= 700; n += 50) {
    disk.earned = Array.from({ length: 500 }, (_, i) => meal(n - 499 + i)).filter((p) => p.ts >= meal(0).ts);
    await openTown();
  }
  const { town } = await openTown();
  assert.equal(town.earned.length, 701, 'each once, though the history only ever held 500');
  assert.deepEqual(town.sheets[0].cells[0].from, [R.pieceKey(meal(0))]);
  assert.equal(R.tray(town).cafe.length, 700);
});

test('a file cut off anywhere gives back the save before it, and is kept aside', async () => {
  disk.earned = [meal(1)];
  await openTown();
  await press(0, 'cafe');
  await press(1, 'house');
  const saved = { town: disk.town, backup: disk.backup };
  for (const cut of [0, 1, 40, saved.town.length >> 1, saved.town.length - 1]) {
    Object.assign(disk, { town: saved.town.slice(0, cut), backup: saved.backup, aside: [] });
    const { state, town } = await openTown();
    assert.equal(state, 'restored');
    assert.equal(town.sheets[0].cells[0].k, 'cafe');
    assert.deepEqual(disk.aside, [saved.town.slice(0, cut)]);
    assert.deepEqual(onDisk(), town, 'put right at once');
    assert.equal((await openTown()).state, 'ok');
  }
  // Closed again after the damaged file was moved, before the town was written back.
  Object.assign(disk, { town: null, backup: saved.backup });
  assert.equal((await openTown()).state, 'restored');
});

test('damaged with no backup: said so, and the pieces still in the history come back', async () => {
  Object.assign(disk, { town: '{"version":1,', earned: [meal(1)] });
  const { state, town } = await openTown();
  assert.deepEqual([state, R.tray(town).cafe.length, disk.asked[0]], ['lost', 1, true]);
  assert.deepEqual(disk.aside, ['{"version":1,']);
});

test('a town from a newer freetime is shown and never written', async () => {
  const newer = JSON.stringify({ ...JSON.parse(R.save(R.place(R.newTown(4, 4), 0, 0, 'house'))), version: R.VERSION + 1 });
  disk.town = newer;
  const { state, town } = await openTown();
  assert.deepEqual([state, town.sheets[0].cells[0].k], ['newer', 'house']);
  assert.equal(await press(1, 'house').then((t) => t.sheets[0].cells[1]), null);
  assert.deepEqual([disk.town, disk.backup, disk.aside], [newer, null, []]);
});
