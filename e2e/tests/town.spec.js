// The paper town in the browser: it has no screen yet, so these tests call the modules the screen will use. What they
// check is where the town is kept, that it never leaves this browser, and that nothing placed is lost.

import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const KEY = 'freetime.web.town.v1';
/** An activity that is in the town and not in the history: the only place it can come from is the town. */
const SECRET = 'only-in-the-town';

async function openApp(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
}

/** Opens the town, places a café made of SECRET on square 0 and a house beside it. */
const build = (page) => page.evaluate(async (id) => {
  const { openTown, changeTown } = await import('/js/town/store.js');
  const R = await import('/js/town/rules.js');
  await openTown();
  await changeTown((t) => R.addEarned(t, [{ id, ts: 1765540000, kind: 'food', title: id, day: '2025-12-12' }]));
  await changeTown((t) => R.place(t, 0, 0, 'cafe'));
  await changeTown((t) => R.place(t, 0, 1, 'house'));
}, SECRET);

const cells = (page) => page.evaluate(async () => {
  const { state, town } = await (await import('/js/town/store.js')).openTown();
  return [state, ...town.sheets[0].cells.slice(0, 2).map((c) => c?.k ?? null)];
});

test('no request ever contains the town, and the export does', async ({ page }) => {
  const sent = [];
  page.on('request', (r) => sent.push(`${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ''}`));
  page.on('websocket', (ws) => ws.on('framesent', (f) => sent.push(String(f.payload))));
  await openApp(page);
  await build(page);

  // Then a bit of everything that talks to the server: start, rate, stamp, the book, a reload, the settings.
  await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    await api.bootstrap();
    const book = await api.book();
    const a = await api.pick(book.daily.id);
    await api.stampPick(book.daily.id, a.ts, { x: 0.5, y: 0.5, tilt: 0, ink: 1 });
    await api.rate(book.daily.id, a.ts, 1);
    await (await import('/js/town/store.js')).openTown();
  });
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  expect(await cells(page)).toEqual(['ok', 'cafe', 'house']);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const [file] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Export local data' }).click()]);
  const exported = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(exported.town.earned[0].id).toBe(SECRET);
  expect(exported.town.sheets[0].cells[0][0]).toBe('cafe');
  expect(exported.history.entries).toHaveLength(1);

  // The stamp gave its piece: the server was asked, with the history alone.
  expect(exported.town.earned).toHaveLength(2);
  expect(sent.filter((s) => s.includes('"town_earned"')).length).toBeGreaterThan(1);
  expect(sent.filter((s) => s.includes('"stamp_pick"'))).toHaveLength(1);
  for (const word of [SECRET, KEY, '"sheets"', '"cells"']) expect(sent.filter((s) => s.includes(word)), word).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('freetime.web.v1'))).not.toContain(SECRET);
});

test('a town cut short comes back from the save before it', async ({ page }) => {
  await openApp(page);
  await build(page);
  const whole = await page.evaluate((key) => localStorage.getItem(key), KEY);
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [KEY, whole.slice(0, 90)]);
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  expect(await cells(page)).toEqual(['restored', 'cafe', null]); // the last press only
  expect(await cells(page)).toEqual(['ok', 'cafe', null]);
  expect(await page.evaluate((key) => localStorage.getItem(`${key}.damaged`), KEY)).toBe(whole.slice(0, 90));
});

test('two tabs keep what each of them placed, and a full storage loses nothing', async ({ page, context }) => {
  await openApp(page);
  await build(page);
  const other = await context.newPage();
  await other.goto('/');
  const place = (tab, squares) => tab.evaluate(async (list) => {
    const { changeTown } = await import('/js/town/store.js');
    const { place: put } = await import('/js/town/rules.js');
    await Promise.all(list.map((i) => changeTown((t) => put(t, 0, i, 'tree'))));
  }, squares);
  await Promise.all([place(page, [20, 21, 22, 23, 24, 25]), place(other, [40, 41, 42, 43, 44, 45])]);
  const trees = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).sheets[0].cells.filter((c) => c && c[0] === 'tree').length, KEY);
  expect(trees).toBe(12);

  const before = await page.evaluate((key) => localStorage.getItem(key), KEY);
  const refused = await page.evaluate(async () => {
    // Leaves less room than the town needs, even without its backup.
    let block = 'x'.repeat(1 << 22);
    for (let n = 0; block; n++) {
      try { localStorage.setItem(`filler${n}`, block); } catch { block = block.slice(block.length >> 1 || 1); }
    }
    const { api } = await import('/js/api.js');
    const { town } = await api.readTown();
    const bigger = JSON.stringify({ ...JSON.parse(town), padding: 'x'.repeat(20000) });
    return api.writeTown(town, bigger).then(() => false, () => true);
  });
  expect(refused).toBe(true);
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(before);
});
