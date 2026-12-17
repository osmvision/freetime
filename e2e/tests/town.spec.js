// The paper town in the browser: where it is kept, that it never leaves this browser, that nothing placed is lost, and
// the screen itself.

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

// ---------------------------------------------------------------- the screen

const DAY = 86400;
const did = (id, category, title, ago) => (
  { id, category, title, tags: [], ts: Math.floor(Date.now() / 1000) - ago * DAY, rating: 1, minutes: 30 });

/** Opens the app as someone who did these activities, on Town. */
async function openTab(page, entries = []) {
  await openApp(page);
  await page.evaluate((list) => {
    const state = JSON.parse(localStorage.getItem('freetime.web.v1'));
    state.history = { ...state.history, entries: list };
    localStorage.setItem('freetime.web.v1', JSON.stringify(state));
    localStorage.setItem('freetime.play.sound', '0');
  }, entries);
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  await expect(page.locator('.town-picture svg')).toBeVisible();
}
/** A point near the front of a square, in pixels. */
const at = (page, x, y) => page.evaluate(([cx, cy]) => {
  const p = new DOMPoint(15 + cx * 100 + 50, 78 + cy * 82 + 66).matrixTransform(document.querySelector('.town-stage svg').getScreenCTM());
  return [p.x, p.y];
}, [x, y]);
const press = async (page, x, y, options) => page.mouse.click(...(await at(page, x, y)), options);
const tool = (page, name) => page.locator('.town-tray').getByRole('button', { name, exact: true });
/** What is saved, as "x,y": "kind floors". */
const saved = (page) => page.evaluate((key) => {
  const { sheets: [{ w, cells }] } = JSON.parse(localStorage.getItem(key));
  return Object.fromEntries(cells.flatMap((c, i) => (c ? [[`${i % w},${Math.floor(i / w)}`, `${c[0]} ${c[1]}`]] : [])));
}, KEY);

test('your town: build with the mouse, landmarks come from what you did, undo, and it is all there after a reload', async ({ page }) => {
  await openTab(page, [did('pasta', 'food', 'Pasta aglio e olio', 1), { ...did('started', 'sport', 'Only started', 1), rating: null }]);
  await expect(page.locator('.town-waiting .town-count')).toHaveText(['1'], { timeout: 20000 }); // the café; Start alone gives nothing
  await page.getByRole('button', { name: 'Start your town' }).click();
  await expect(page.locator('.town-tray button')).toHaveCount(6);

  await press(page, 4, 3);
  await press(page, 4, 3);
  await expect.poll(() => saved(page)).toEqual({ '4,3': 'house 2' });
  await press(page, 5, 3);
  await expect(page.locator('.town-window .game-status')).toContainText('New in your town: an arch');

  await tool(page, 'Café').click();
  await press(page, 7, 3);
  await press(page, 8, 3); // the only café is placed: nothing happens, and it says why
  await expect(page.locator('.town-window .game-status')).toContainText('None left to place.');
  await expect.poll(() => saved(page)).toEqual({ '4,3': 'house 2', '5,3': 'house 1', '7,3': 'cafe 1' });

  // A whole drag is undone in one go.
  await tool(page, 'Path').click();
  await page.mouse.move(...(await at(page, 1, 5)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 6, 5)), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Object.keys(await saved(page)).length).toBe(9);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => Object.keys(await saved(page)).length).toBe(3);

  // A right click puts away, and the café waits in the tray again.
  await press(page, 7, 3, { button: 'right' });
  await expect(tool(page, 'Café').locator('.town-count')).toHaveText('1');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => saved(page)).toEqual({ '4,3': 'house 2', '5,3': 'house 1', '7,3': 'cafe 1' });

  // A click beside the sheet doesn't close the window; Escape does, and the tab knows where the café came from.
  await page.mouse.click(4, 4);
  await expect(page.locator('.town-window')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.town-window')).toHaveCount(0);
  await expect(page.locator('.town-standing li')).toContainText('Pasta aglio e olio');
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  expect(await cells(page)).toEqual(['ok', null, null]);
  expect(await saved(page)).toEqual({ '4,3': 'house 2', '5,3': 'house 1', '7,3': 'cafe 1' });
});

test('a tab is not overwritten by the one that was still loading', async ({ page }) => {
  await openApp(page);
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  await page.route('**/api/**', async (route) => {
    if ((route.request().postData() ?? '').includes('get_history')) await slow;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('tab', { name: 'Town' }).click();
  await expect(page.locator('.town-picture svg')).toBeVisible();
  const [response] = await Promise.all([page.waitForResponse((r) => (r.request().postData() ?? '').includes('get_history')), answer()]);
  await response.finished();
  await page.waitForTimeout(300);
  await expect(page.locator('.town-picture svg')).toBeVisible();
});

test('your town opens at once when the server is slow, and the pieces come after', async ({ page }) => {
  let answer;
  const slow = new Promise((resolve) => { answer = resolve; });
  await page.route('**/api/**', async (route) => {
    if ((route.request().postData() ?? '').includes('town_earned')) await slow;
    await route.continue();
  });
  await openTab(page, [did('pasta', 'food', 'Pasta aglio e olio', 1)]);
  await page.getByRole('button', { name: 'Start your town' }).click();
  await expect(page.locator('.town-stage svg')).toBeVisible();
  await press(page, 4, 3);
  await expect.poll(() => saved(page)).toEqual({ '4,3': 'house 1' });
  await expect(tool(page, 'Café')).toHaveCount(0);
  answer();
  await expect(tool(page, 'Café')).toBeVisible();
  await tool(page, 'Café').click();
  await press(page, 5, 3);
  await expect.poll(() => saved(page)).toEqual({ '4,3': 'house 1', '5,3': 'cafe 1' });
});

test('Town opens on the town, with the badges and the history beside it', async ({ page }) => {
  await openTab(page, [did('pasta', 'food', 'Pasta aglio e olio', 1)]);
  await expect(page.getByRole('tab')).toHaveText(['Town', 'Badges', 'History']);
  await page.getByRole('tab', { name: 'Badges' }).click();
  await expect(page.locator('.badges-panel')).toBeVisible();
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.locator('.entry')).toContainText('Pasta aglio e olio');
  await page.getByRole('button', { name: 'Feed', exact: true }).click();
  await page.keyboard.press('Alt+4');
  await expect(page.locator('.town-picture svg')).toBeVisible();
});

test('a stamp says which landmark it gives, and deleting the town gives them all back', async ({ page }) => {
  await openApp(page);
  await page.locator('.coupon').getByRole('button', { name: 'Start' }).first().click();
  await page.locator('.now-strip').getByRole('button', { name: 'I’m done' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  await dialog.getByRole('button', { name: /^Stamp/ }).first().click();
  await expect(dialog.getByRole('status').filter({ hasText: 'for your town' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Loved it' }).click();
  await expect(dialog).toHaveCount(0);

  await page.locator('[data-view="history"]').click();
  await expect(page.locator('.town-waiting .town-count')).toHaveText(['1']);
  await page.evaluate(async () => {
    const { changeTown } = await import('/js/town/store.js');
    const R = await import('/js/town/rules.js');
    await changeTown((town) => R.place(town, 0, 0, Object.entries(R.tray(town)).find(([, list]) => list.length)[0]));
  });
  expect((await cells(page))[1]).not.toBeNull();

  await page.locator('.nav [data-view="settings"]').click();
  await page.getByRole('button', { name: 'Delete my town' }).click();
  expect((await cells(page))[1], 'one press is not enough').not.toBeNull();
  await page.getByRole('button', { name: 'Click again to delete it for good' }).click();
  await expect(page.getByText('Your town is deleted')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('freetime.web.town')))).toEqual([]);
  await page.locator('[data-view="history"]').click();
  await expect(page.locator('.town-waiting .town-count')).toHaveText(['1']);
});

test('your town: the keyboard alone, with every square read out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openTab(page);
  await page.getByRole('button', { name: 'Start your town' }).focus();
  await page.keyboard.press('Enter');
  const stage = page.locator('.town-stage'), said = page.locator('.town-window p[aria-live]');
  await expect(stage).toBeFocused();
  await page.keyboard.press('ArrowRight'); // shows where you are: the middle
  await expect(said).toContainText('Row 5, column 8. Nothing here.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(said).toContainText('Row 5, column 9. House. an arch.');
  await page.keyboard.press('2');
  await expect(tool(page, 'Tree')).toHaveAttribute('aria-pressed', 'true');
  await stage.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => saved(page)).toEqual({ '7,4': 'house 1', '8,4': 'house 1', '8,5': 'tree 1' });
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(() => saved(page)).toEqual({ '7,4': 'house 1', '8,4': 'house 1' });
  await page.keyboard.press('Escape');
  await expect(page.locator('.town-window')).toHaveCount(0);
});

test.describe('on a phone, in French', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'fr-FR' });

  test('your town: taps, a long press, squares big enough, and nothing left in English', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
    await page.evaluate((list) => {
      const state = JSON.parse(localStorage.getItem('freetime.web.v1'));
      state.history = { ...state.history, entries: list };
      localStorage.setItem('freetime.web.v1', JSON.stringify(state));
      localStorage.setItem('freetime.play.sound', '0');
    }, ['food', 'learn', 'video', 'social', 'sport', 'create', 'chill', 'game'].map((kind, n) => did(`x${n}`, kind, 'Pâtes', n + 1)));
    await page.reload();
    await page.getByRole('button', { name: 'Ville', exact: true }).click();
    await page.getByRole('button', { name: 'Commencer ta ville' }).click();

    const tools = page.locator('.town-tray button');
    await expect(tools).toHaveCount(13, { timeout: 20000 });
    for (const box of await tools.evaluateAll((all) => all.map((b) => b.getBoundingClientRect().toJSON()))) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
      expect(box.bottom).toBeLessThanOrEqual(844);
    }
    const [x0] = await at(page, 0, 0), [x1] = await at(page, 1, 0);
    expect(x1 - x0).toBeGreaterThanOrEqual(44);

    for (const [x, y] of [[2, 3], [3, 3], [3, 3]]) await page.touchscreen.tap(...(await at(page, x, y)));
    await expect.poll(() => saved(page)).toEqual({ '2,3': 'house 1', '3,3': 'house 2' });
    await expect(page.locator('.town-window .game-status')).toContainText('Nouveau dans ta ville');
    const names = await tools.evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')));
    expect(names).toEqual(['Maison', 'Arbre', 'Chemin', 'Eau', 'Café', 'Bibliothèque', 'Cinéma', 'Place', 'Terrain de sport', 'Atelier', 'Serre', 'Salle d’arcade', 'Ranger']);
    await tools.last().tap();
    await page.touchscreen.tap(...(await at(page, 2, 3)));
    await expect.poll(() => saved(page)).toEqual({ '3,3': 'house 2' });
  });
});
