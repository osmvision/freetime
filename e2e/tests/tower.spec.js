// Ticket Tower. The rounds are exact: the clock of the page is stopped and moved by hand, and the seed is given to
// openTower(), so a press lands on the very step it is meant for and the score can be computed here with the rules.

import { test, expect } from '@playwright/test';
import { simulate } from '../../desktop/ui/js/tower/logic.js';

// The same round as in supabase/tests/tower.test.mjs: it ends on a miss, at the last press.
const SEED = 7;
const PRESSES = [85, 165, 236, 305, 379, 457, 530, 593, 670, 745, 799, 868, 936, 997, 1057, 1124, 1192, 1249, 1306, 1368, 1431];

// The clock moves frame by frame, and every frame is drawn: a long round takes longer than usual on a slow machine.
test.describe.configure({ timeout: 90000 });

function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** The Games page of a new user, with a clock the test can stop. */
async function openGames(page) {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  await toGames(page);
}

async function toGames(page) {
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await expect(page.locator('.tower-promo')).toBeVisible();
}

const tower = (page) => page.getByRole('dialog', { name: 'Ticket Tower' });
const phase = (page) => page.locator('.tower').getAttribute('data-phase');
const stopClock = async (page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));

/** Opens a window where every round is the same, and stops the clock. */
async function openSeeded(page, options = {}) {
  await page.evaluate(async (o) => {
    const { openTower } = await import('/js/tower/screen.js');
    openTower(o);
  }, { seed: SEED, ...options });
  await stopClock(page);
}

/** Moves the clock to a step of the round, counted from now. */
function timeline(page) {
  let at = 0;
  return async (tick) => {
    const ms = Math.round((tick * 1000) / 60);
    if (ms > at) await page.clock.runFor(ms - at);
    at = ms;
  };
}

/** Starts a solo round and drops the tickets at these steps. */
async function playSolo(page, presses, key = 'Space') {
  await tower(page).getByRole('button', { name: /^(Start|Play again)$/ }).click();
  const until = timeline(page);
  for (const tick of presses) {
    await until(tick);
    await page.keyboard.press(key);
  }
}

/** Drops tickets as soon as each one can be: whatever the seed, no tower survives that for long. */
async function dropTooEarly(page, ...keys) {
  for (let i = 0; i < 40 && (await phase(page)) === 'play'; i++) {
    await page.clock.runFor(320);
    await page.keyboard.press(keys[i % keys.length]);
  }
  expect(await phase(page)).toBe('over');
}

/** Lets the countdown of two players (or after a pause) pass, to its exact end. */
async function passCountdown(page) {
  for (let i = 0; i < 200 && (await phase(page)) === 'count'; i++) await page.clock.runFor(16);
  expect(await phase(page)).toBe('play');
}

test('Ticket Tower: a solo round to a miss gives the score of the rules, and the best score survives a reload', async ({ page }) => {
  const errors = trackErrors(page);
  await openGames(page);
  await openSeeded(page);
  await playSolo(page, PRESSES);
  const expected = simulate(SEED, PRESSES);
  expect(expected.ended).toBe('miss');

  const game = tower(page);
  await expect(game.locator('.game-status')).toHaveText(`New best! ${expected.score} points`);
  await expect(game.getByRole('button', { name: 'Play again' })).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(game.locator('.tower-total')).toHaveText(`${expected.score} points`);
  await expect(game.locator('.tower-result')).toContainText(`${expected.height} tickets · ${expected.perfects} perfect`);
  await expect(game.getByRole('button', { name: 'Play again' })).toBeFocused();
  await expect(game.locator('.game-idea').getByRole('button', { name: 'Try it' })).toBeVisible();

  // What a duel will send: the seed and the presses, which replay to the same score.
  const run = await page.evaluate(async () => (await import('/js/tower/screen.js')).lastRun());
  expect(run).toMatchObject({ rules: 1, seed: SEED, presses: PRESSES, ...expected });

  // Nothing starts by itself.
  await page.clock.fastForward(60000);
  expect(await phase(page)).toBe('over');

  // A worse round keeps the best one.
  await playSolo(page, PRESSES.slice(0, 2));
  await page.keyboard.press('Space'); // too early: the ticket is still arriving, nothing happens
  await expect(game.locator('.tower-score')).toHaveText(String(simulate(SEED, PRESSES.slice(0, 2)).score));
  await dropTooEarly(page, 'Space');
  await page.clock.runFor(1500);
  await expect(game.locator('.tower-result')).toContainText(`Your best: ${expected.score}`);

  await page.clock.resume();
  await page.reload();
  await toGames(page);
  await expect(page.locator('.tower-promo-best')).toContainText(String(expected.score));
  await page.locator('.tower-promo').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(tower(page).locator('.game-vs')).toHaveText(`Best ${expected.score}`);
  expect(errors).toEqual([]);
});

test('Ticket Tower: with the keyboard alone, from the Games page to the end and back', async ({ page }) => {
  const errors = trackErrors(page);
  await openGames(page);
  const open = page.locator('.tower-promo').getByRole('button', { name: 'Play', exact: true });
  await open.focus();
  await page.keyboard.press('Enter');
  const game = tower(page);
  await expect(game.getByRole('button', { name: 'Start' })).toBeFocused();
  await stopClock(page);
  await page.keyboard.press('Enter');
  expect(await phase(page)).toBe('play');
  await dropTooEarly(page, 'Space', 'Enter');
  // Still pressing: "Play again" waits for calm.
  for (let i = 0; i < 6; i++) {
    await page.clock.runFor(300);
    await page.keyboard.press('Space');
  }
  expect(await phase(page)).toBe('over');
  await page.clock.runFor(1000);
  await expect(game.getByRole('button', { name: 'Play again' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await phase(page)).toBe('play');
  await page.keyboard.press('Escape');
  await expect(game).toHaveCount(0);
  await expect(page.locator('.tower-promo')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Ticket Tower: two players, a key each by its place on the keyboard, and a clear winner', async ({ page }) => {
  const errors = trackErrors(page);
  await openGames(page);
  await openSeeded(page, { players: 2 });
  const game = tower(page);
  // Player 1 takes another key, then the key of player 2: they swap.
  await game.getByRole('button', { name: 'Change the key of player 1' }).click();
  await page.keyboard.press('q');
  await expect(game.locator('.tower-key-row kbd')).toHaveText(['Q', 'L']);
  await game.getByRole('button', { name: 'Change the key of player 1' }).click();
  await page.keyboard.press('l');
  await expect(game.locator('.tower-key-row kbd')).toHaveText(['L', 'Q']);
  await game.getByRole('button', { name: 'Change the key of player 2' }).click();
  await page.keyboard.press('Escape'); // changes nothing, and leaves the window open
  await expect(game.locator('.tower-key-row kbd')).toHaveText(['L', 'Q']);

  await game.getByRole('button', { name: 'Start' }).click();
  await expect(game.locator('.tower-count')).toHaveText('3');
  await passCountdown(page);
  // Player 1 plays the known round; player 2 stops after four drops, then misses.
  const first = PRESSES.slice(0, 10);
  const second = PRESSES.slice(0, 4);
  const until = timeline(page);
  for (const tick of first) {
    await until(tick);
    await page.keyboard.press('KeyL');
    // The same place on an AZERTY keyboard prints another letter.
    if (second.includes(tick)) await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'a', bubbles: true })));
  }
  const scores = game.locator('.tower-score');
  await expect(scores).toHaveText([String(simulate(SEED, first).score), String(simulate(SEED, second).score)]);
  await dropTooEarly(page, 'KeyL', 'KeyQ');
  await page.clock.runFor(1500);
  await expect(game.locator('.game-status')).toHaveText('Player 1 wins!');
  await expect(game.locator('.tower-verdict')).toHaveText('Player 1 wins!');
  await expect(game.locator('.tower-seat.p0 .tower-stamp')).toHaveText('Winner');
  await expect(game.locator('.game-idea')).toBeVisible();

  // On a touch screen or with a mouse: each half is a player.
  await page.clock.runFor(1000);
  await game.getByRole('button', { name: 'Play again' }).click();
  await passCountdown(page);
  const box = await game.locator('.tower-seats').boundingBox();
  const again = timeline(page);
  await again(PRESSES[0]);
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await expect(scores.nth(0)).toHaveText('0');
  await expect(scores.nth(1)).not.toHaveText('0');
  expect(errors).toEqual([]);
});

test('Ticket Tower: a hidden window pauses the round, and it goes on after a countdown', async ({ page }) => {
  await openGames(page);
  await openSeeded(page);
  const game = tower(page);
  await playSolo(page, PRESSES.slice(0, 3));
  const hide = (hidden) => page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await hide(true);
  await expect(game.locator('.game-status')).toHaveText('Paused');
  const left = await game.locator('.tower-time').textContent();
  await page.clock.runFor(30000);
  await hide(false);
  await page.keyboard.press('Space'); // on "Continue": it must not drop a ticket
  expect(await phase(page)).toBe('count');
  await passCountdown(page);
  await expect(game.locator('.tower-time')).toHaveText(left);
  // The very same round goes on: the next drop lands where it would have.
  const until = timeline(page);
  await until(PRESSES[3] - PRESSES[2] - 1);
  await page.keyboard.press('Space');
  await expect(game.locator('.tower-score')).not.toHaveText(String(simulate(SEED, PRESSES.slice(0, 3)).score));
  expect(await phase(page)).toBe('play');
});

test('Ticket Tower: without motion, and slower with its own best score', async ({ page }) => {
  const errors = trackErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGames(page);
  await openSeeded(page);
  const game = tower(page);
  await playSolo(page, PRESSES);
  await page.clock.runFor(1500);
  const { score } = simulate(SEED, PRESSES);
  await expect(game.locator('.tower-total')).toHaveText(`${score} points`);

  await game.getByRole('button', { name: 'Speed' }).click();
  await game.getByRole('button', { name: 'Slower' }).click();
  await expect(game.getByRole('button', { name: 'Slower' })).toHaveAttribute('aria-pressed', 'true');
  await expect(game.locator('.game-vs')).toHaveText('');
  await playSolo(page, [142]); // the first ticket, at six tenths of the speed
  await expect(game.locator('.tower-score')).not.toHaveText('0');
  await page.clock.runFor(62000);
  await expect(game.locator('.tower-verdict')).toHaveText('A whole minute!');
  const best = await page.evaluate(() => JSON.parse(localStorage.getItem('freetime.tower.best')));
  expect(best.normal.score).toBe(score);
  expect(best.slow.height).toBe(1);
  // A slower round is never offered to a duel.
  const run = await page.evaluate(async () => (await import('/js/tower/screen.js')).lastRun());
  expect(run.score).toBe(score);
  expect(errors).toEqual([]);
});
