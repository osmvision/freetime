// What a new user does in the first minutes, signed out. Each test checks that the page shows its
// real content, not only that nothing threw: a page that catches its own error and shows
// "Could not load…" passes a no-error check but fails here.

import { test, expect } from '@playwright/test';

/** Errors thrown in the page. Signed-out requests answered 400 are expected and not counted. */
function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/**
 * The first idea of a new user. Alone, it shows in under a second; right after the server starts,
 * with every worker opening a browser at once, it has been seen to take up to 12 s. Only this first
 * appearance gets the extra time: every other check keeps the default 5 s.
 */
const FIRST_IDEA = { timeout: 20000 };

/** Opens the app as a new user and skips the welcome window. */
async function openDiscover(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
}

const leadTitle = (page) => page.locator('.coupon').getByRole('heading').first();

test('a new user sees the welcome window, then a lead idea and the rest of the book', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Set me up' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();

  await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
  await expect(leadTitle(page)).not.toBeEmpty();
  await expect(page.locator('.leaf').first()).toBeVisible();
  expect(errors).toEqual([]);
});

// The best pick leads: its Start button is on screen when Discover opens, without scrolling, on a
// small laptop and on a phone (where the context folds into one line that opens on a tap).
for (const [device, viewport] of [['a small laptop', { width: 1280, height: 720 }], ['a phone', { width: 390, height: 844 }]]) {
  test(`Start is on screen without scrolling on ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openDiscover(page);
    const start = page.locator('.coupon').getByRole('button', { name: 'Start' }).first();
    const onScreen = async () => {
      await expect(start).toBeInViewport({ ratio: 1 });
      // Not hidden under the bottom navigation on a phone either.
      const nav = await page.locator('.nav').boundingBox();
      const box = await start.boundingBox();
      if (nav && nav.y > box.y) expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
    };
    await onScreen();
    // Whatever idea comes first: a long one (a two-line title, two lines of text) too.
    await page.locator('.coupon').first().evaluate((el) => {
      el.querySelector('.coupon-title').textContent = 'Learn a song on an instrument you have at home tonight';
      const detail = el.querySelector('.coupon-detail');
      if (detail) detail.textContent = 'Guitar, keyboard, ukulele, even a recorder: one song, slowly, until you can play it through without stopping once.';
    });
    await onScreen();
  });
}

test('an answer of the assistant can be reported, and is shown before it is sent', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freetime.assistant.v2.local', JSON.stringify([
    { role: 'user', content: 'My private question' }, { role: 'assistant', content: 'A bad answer', ideas: [] },
  ])));
  const sent = [];
  await page.route('**/api/invoke', (route) => {
    const { cmd, args } = route.request().postDataJSON();
    if (cmd !== 'send_support_ticket') return route.continue();
    sent.push(args);
    return route.fulfill({ json: { value: 7, patch: {} } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'Open the assistant' }).click();
  await page.getByRole('button', { name: 'Report this answer' }).click();
  const box = page.getByLabel('Describe the problem');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/A bad answer/);
  await page.keyboard.type('It is wrong.');
  expect(sent).toEqual([]);
  await page.locator('.problem-form').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.problem-form')).toHaveCount(0);
  const ticket = sent[0].ticket ?? sent[0];
  expect(ticket).toMatchObject({ category: 'other', screen: 'assistant' });
  expect(ticket.message).toMatch(/^It is wrong\.\s+The assistant’s answer:\nA bad answer$/);
  expect(JSON.stringify(sent)).not.toContain('private question');
});

// The top bar fits on laptops, in French (the longest tab names), with the sign-in chip in view.
test.describe('in French', () => {
  test.use({ locale: 'fr-FR' });

  // YouTube follows the app's language: the engine is told, so it reads French channels and
  // searches in French (which channels exactly is checked by the core's unit tests).
  test('the app tells the engine it speaks French', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
    await expect
      .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('freetime.web.v1') || '{}').config?.lang))
      .toBe('fr');
  });

  test('the top bar fits from 1101 to 1700 px wide', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
    await expect(page.locator('.tag-sync')).toBeVisible();
    for (const view of ['discover', 'history']) {
      await page.locator(`.nav-item[data-view="${view}"]`).click();
      for (const width of [1101, 1180, 1280, 1366, 1440, 1550, 1700]) {
        await page.setViewportSize({ width, height: 800 });
        const overflow = await page.locator('.topbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth);
        expect(overflow, `${view} at ${width} px`).toBe(0);
        await expect(page.locator('#me-chip')).toBeInViewport({ ratio: 1 });
      }
    }
  });
});

test('the bar asks for the city only where Discover does not already ask', async ({ page }) => {
  await openDiscover(page);
  await expect(page.getByText('Where are you?')).toBeVisible();
  const cityTag = page.locator('.topbar').getByRole('button', { name: 'Set your city' });
  await expect(page.locator('.tag-sync')).toBeVisible();
  await expect(cityTag).toBeHidden();
  await page.locator('.nav-item[data-view="history"]').click();
  await expect(cityTag).toBeVisible();
  await cityTag.click();
  await expect(page.locator('#view-settings')).toBeVisible();
});

// When the online sources arrive, the picks refresh by themselves. The ticket the user is reading
// stays put; a new best pick opens the book below instead. The first answer is made partial (as
// before Steam, YouTube and the weather are in) and the second one puts another idea on top.
test('the automatic refresh keeps the ticket on screen', async ({ page }) => {
  let calls = 0;
  // The refresh answers only once the test has looked at the first ticket.
  let looked;
  const lookedAt = new Promise((resolve) => { looked = resolve; });
  await page.route('**/api/invoke', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.cmd !== 'suggest') return route.continue();
    calls += 1;
    if (calls > 1) await lookedAt;
    const response = await route.fetch();
    const json = await response.json();
    const res = json.value;
    if (calls === 1) res.partial = true;
    else if (res.best && res.groups[0]?.items.length) {
      const next = res.groups[0].items.shift();
      res.groups[0].items.unshift(res.best);
      res.best = next;
    }
    await route.fulfill({ response, json });
  });
  await openDiscover(page);
  const title = await leadTitle(page).textContent();
  await page.locator('.coupon').first().evaluate((el) => { el.dataset.seen = 'yes'; });
  await expect(page.locator('.partial-note')).toBeVisible();
  looked();

  await expect.poll(() => calls).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.partial-note')).toHaveCount(0);
  // The same ticket, not a new one with the same title.
  await expect(page.locator('.coupon[data-seen="yes"]')).toBeVisible();
  await expect(leadTitle(page)).toHaveText(title);
  // The new best pick opens the rest of the book.
  await expect(page.locator('.leaf').first()).not.toContainText(title);
});

// After Start, the idea is in progress: "I'm done" asks how it was right away, not next time.
test('Start, then "I’m done": stamp the ticket, and one tap to say how it was', async ({ page }) => {
  page.on('popup', (popup) => popup.close().catch(() => {}));
  await openDiscover(page);
  const title = await leadTitle(page).textContent();
  await page.locator('.coupon').getByRole('button', { name: 'Start' }).first().click();

  const strip = page.locator('.now-strip');
  await expect(strip).toContainText('In progress:');
  await expect(strip).toContainText(title);
  // The ticket can't be started twice.
  await expect(page.locator('.coupon').getByRole('button', { name: 'In progress' })).toBeDisabled();

  // Still there after a reload: people leave to do the thing and come back.
  await page.reload();
  await expect(strip).toContainText(title);

  // Leaving without stamping changes nothing.
  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  await strip.getByRole('button', { name: 'I’m done' }).click();
  await expect(dialog).toContainText(title);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(strip).toContainText(title);

  await strip.getByRole('button', { name: 'I’m done' }).click();
  await dialog.getByRole('button', { name: 'Stamp it' }).click();
  await dialog.getByRole('button', { name: 'Loved it' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(strip).toHaveCount(0);

  // Answered once: a reload doesn't ask again.
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
  await expect(page.locator('#view-discover .strip').filter({ hasText: title })).toHaveCount(0);
});

// Not rating isn't "didn't do it": the ticket of the day (always a built-in idea) keeps its stamp.
test('Skip after "I’m done", or taking a rating back, keeps the stamp', async ({ page }) => {
  page.on('popup', (popup) => popup.close().catch(() => {}));
  await openDiscover(page);
  const daily = page.locator('.mini-ticket.daily');
  const title = (await daily.locator('strong').textContent()).trim();
  await daily.getByRole('button').click();
  await page.locator('.now-strip').getByRole('button', { name: 'I’m done' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  await dialog.getByRole('button', { name: 'Stamp it' }).click();
  await dialog.getByRole('button', { name: 'Skip' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(daily).toContainText('Stamped');

  await page.getByRole('button', { name: 'Town', exact: true }).click();
  await page.getByRole('tab', { name: 'History' }).click();
  const loved = page.getByRole('button', { name: `Loved it: ${title}` });
  await expect(loved).toHaveAttribute('aria-pressed', 'false');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-pressed', 'true');
  await loved.click();
  await expect(loved).toHaveAttribute('aria-pressed', 'false');
  await page.reload();
  await page.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(daily).toContainText('Stamped');
});

test('the mark you stamp by hand is the same in the ticket book, also after a reload', async ({ page }) => {
  const errors = trackErrors(page);
  page.on('popup', (popup) => popup.close().catch(() => {}));
  await openDiscover(page);
  const daily = page.locator('.mini-ticket.daily');
  const title = (await daily.locator('strong').textContent()).trim();
  await daily.getByRole('button').click();
  await page.locator('.now-strip').getByRole('button', { name: 'I’m done' }).click();

  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  const mark = dialog.locator('.imprint').first();
  await dialog.getByRole('button', { name: 'Stamp it' }).waitFor();
  // Move the stamp off its usual spot first, with the keyboard.
  for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowUp']) await page.keyboard.press(key);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Loved it' })).toBeVisible();
  const vars = (el) => ['--x', '--y', '--tilt', '--ink'].map((v) => Math.round(parseFloat(el.style.getPropertyValue(v)) * 100) / 100);
  const pressed = await mark.evaluate(vars);
  await dialog.getByRole('button', { name: 'Loved it' }).click();
  await expect(dialog).toHaveCount(0);

  for (const again of [false, true]) {
    if (again) {
      await page.reload();
      await expect(page.locator('.coupon')).toBeVisible(FIRST_IDEA);
    }
    await page.locator('.today-book').click();
    const card = page.locator('.book-ticket.stamped').filter({ hasText: title });
    expect(await card.locator('.imprint').evaluate(vars)).toEqual(pressed);
    await page.getByRole('button', { name: 'Discover', exact: true }).click();
  }
  expect(errors).toEqual([]);
});

test('on a phone, the context folds into one line that opens on a tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDiscover(page);
  const summary = page.locator('.filters-summary');
  await expect(summary).toBeVisible();
  await expect(page.locator('.context')).toBeHidden();

  await summary.click();
  await expect(summary).toHaveAttribute('aria-expanded', 'true');
  await page.locator('.context').getByRole('button', { name: /^Time:/ }).click();
  await page.locator('.menu .option', { hasText: '30 min' }).click();
  await expect(summary).toContainText('30 min');
});

test('every main page opens without an error', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  for (const name of ['Feed', 'Games', 'Friends', 'Messages', 'Town', 'Settings', 'Discover']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByText(/^Could not load/)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

// "Surprise me": the departure board turns, locks onto the pick, then the ticket is issued.

/** Answers every "surprise" only once `release()` is called, and keeps what was asked and drawn. */
async function holdSurprise(page) {
  const draws = [];
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/invoke', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.cmd !== 'surprise') return route.continue();
    const draw = { req: body.args.req, title: null };
    draws.push(draw);
    await released;
    const response = await route.fetch();
    draw.title = (await response.json()).value.pick.title;
    await route.fulfill({ response });
  });
  return { draws, release };
}

const board = (page) => page.locator('.departures');

test('"Surprise me" turns the board, locks onto the pick and issues its ticket', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  const { draws, release } = await holdSurprise(page);
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await expect(board(page)).toBeVisible();
  // Screen readers get the ticket, not the letters.
  await expect(board(page)).toHaveAttribute('aria-hidden', 'true');
  // What the board reads last, and how long it stays once the pick is there.
  await page.evaluate(() => {
    window.last = '';
    const flaps = document.querySelector('.departures').children;
    const look = () => {
      if (!flaps[0].isConnected) return;
      window.last = [...flaps].map((f) => f.textContent).join('').replace(/ +/g, '');
      requestAnimationFrame(look);
    };
    look();
  });
  release();
  await expect(page.locator('.coupon')).toContainText('Surprise');
  await expect(board(page)).toHaveCount(0);
  expect(draws).toHaveLength(1);
  // Without the spaces: a title that fills a line to its end has none there, the next line does the job.
  expect(await page.evaluate(() => window.last)).toBe(draws[0].title.toUpperCase().replace(/ +/g, ''));
  await expect(leadTitle(page)).toHaveText(draws[0].title);
  // The keyboard stays on the button, ready for another draw.
  await expect(page.getByRole('button', { name: 'Surprise me' })).toBeFocused();
  expect(errors).toEqual([]);
});

test('R draws a surprise for the chosen context, and Escape, Enter, R or a click skips the board', async ({ page }) => {
  // A board that never locks by itself: only skipping can bring the ticket.
  await page.addInitScript(() => {
    const now = performance.now.bind(performance);
    performance.now = () => (window.frozen ??= now());
  });
  await openDiscover(page);
  await page.getByRole('button', { name: /^Budget/ }).click();
  await page.locator('.menu').getByRole('button', { name: 'Free', exact: true }).click();
  const { draws, release } = await holdSurprise(page);
  await page.evaluate(() => document.activeElement.blur());

  // Skipped before the pick arrives: the ticket shows as soon as it does. (R waits for the new budget's picks.)
  await expect(async () => {
    await page.keyboard.press('r');
    await expect(board(page)).toBeVisible({ timeout: 300 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(board(page)).toBeVisible();
  release();
  await expect(leadTitle(page)).toBeVisible();
  expect(draws[0].req.budget).toBe('free');

  // And after: each way goes straight to the ticket that was drawn, without another draw.
  const ways = [() => page.keyboard.press('Enter'), () => page.keyboard.press(' '), () => page.keyboard.press('r'), () => board(page).click()];
  for (const [i, skip] of ways.entries()) {
    await page.keyboard.press('r');
    await expect(board(page)).toBeVisible();
    await expect.poll(() => draws[i + 1]?.title).toBeTruthy();
    await skip();
    await expect(board(page)).toHaveCount(0);
    await expect(leadTitle(page)).toHaveText(draws[i + 1].title);
  }
  expect(draws).toHaveLength(ways.length + 1);
});

test('the board leaves the keys to a window opened over it, and gives way to a new choice', async ({ page }) => {
  await openDiscover(page);
  const { draws, release } = await holdSurprise(page);
  await page.getByRole('button', { name: 'Surprise me' }).click();
  await expect(board(page)).toBeVisible();

  // Escape closes the menu; the board goes on.
  await page.getByRole('button', { name: /^Time/ }).click();
  await expect(page.locator('.menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  await expect(board(page)).toBeVisible();
  // So does another page: nothing is skipped from there.
  await page.keyboard.press('Alt+4');
  await expect(page.locator('#view-discover')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+1');
  await expect(board(page)).toBeVisible();

  // Another length of time: the draw no longer fits, so new picks take its place for good.
  await page.getByRole('button', { name: /^Time/ }).click();
  await page.locator('.menu').getByRole('button', { name: '2h', exact: true }).click();
  await expect(board(page)).toHaveCount(0);
  await expect(page.locator('.coupon')).toBeVisible();
  const title = await leadTitle(page).textContent();
  release();
  await expect.poll(() => draws[0].title).toBeTruthy();
  await expect(leadTitle(page)).toHaveText(title);
  await expect(page.locator('.coupon')).toContainText('Admit one');
});

test('"Surprise me" without motion shows the ticket directly; a failed or empty draw says so', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDiscover(page);
  const { draws, release } = await holdSurprise(page);
  await page.keyboard.press('r');
  await expect.poll(() => draws.length).toBe(1);
  await expect(board(page)).toHaveCount(0);
  release();
  await expect(page.locator('.coupon')).toContainText('Surprise');
  await expect(leadTitle(page)).toHaveText(draws[0].title);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/invoke', (route) =>
    route.request().postDataJSON()?.cmd === 'surprise' ? route.fulfill({ status: 500, json: { error: 'No luck' } }) : route.fallback());
  await page.keyboard.press('r');
  await expect(page.locator('#toasts')).toContainText('No luck');
  await expect(page.locator('.coupon')).toContainText('Admit one');
  await expect(board(page)).toHaveCount(0);

  await page.route('**/api/invoke', (route) =>
    route.request().postDataJSON()?.cmd === 'surprise' ? route.fulfill({ json: { value: { pick: null, alternatives: [] }, patch: {} } }) : route.fallback());
  await page.keyboard.press('r');
  await expect(page.locator('#view-discover')).toContainText('Nothing fits right now');
  await expect(board(page)).toHaveCount(0);
});

test('"Not this one" replaces the lead idea and asks why', async ({ page }) => {
  await openDiscover(page);
  const before = (await leadTitle(page).textContent()).trim();

  await page.locator('.coupon').getByRole('button', { name: 'Not this one' }).click();

  const why = page.locator('.not-now');
  await expect(why).toContainText(before);
  await expect(why.getByRole('button', { name: 'Too long' })).toBeVisible();
  await expect(leadTitle(page)).not.toHaveText(before);

  await why.getByRole('button', { name: 'Another time' }).click();
  await expect(page.getByText('Noted: it will come back in a few days')).toBeVisible();
  await expect(why).toHaveCount(0);
});

test('"Not now" on an idea of the book removes it and asks why', async ({ page }) => {
  await openDiscover(page);
  const leaf = page.locator('.leaf').first();
  const title = (await leaf.getByRole('heading').textContent()).trim();

  await leaf.getByRole('button', { name: `Not now: ${title}` }).click();

  await expect(page.locator('.leaf', { hasText: title })).toHaveCount(0);
  await expect(page.locator('.not-now')).toContainText(title);
});

test('"Never suggest" hides an idea, and Settings brings it back', async ({ page }) => {
  await openDiscover(page);
  const leaf = page.locator('.leaf').first();
  const title = (await leaf.getByRole('heading').textContent()).trim();

  await leaf.getByRole('button', { name: `Never suggest: ${title}` }).click();
  await expect(page.locator('.leaf', { hasText: title })).toHaveCount(0);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const hidden = page.locator('section', { has: page.getByRole('heading', { name: 'Hidden ideas' }) });
  const entry = hidden.locator('.entry', { hasText: title });
  await expect(entry).toBeVisible();

  await entry.getByRole('button', { name: 'Show again' }).click();
  await expect(hidden.locator('.entry', { hasText: title })).toHaveCount(0);
});

test('Settings: add your own idea, then remove it', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();

  const mine = page.locator('section', { has: page.getByRole('heading', { name: 'Your own ideas' }) });
  await mine.getByPlaceholder('e.g. Feed the ducks at the lake').fill('Feed the ducks at the lake');
  await mine.getByRole('button', { name: 'Add this idea' }).click();

  const entry = mine.locator('.my-ideas .entry', { hasText: 'Feed the ducks at the lake' });
  await expect(entry).toBeVisible();

  await entry.getByRole('button', { name: 'Remove: Feed the ducks at the lake' }).click();
  await expect(entry).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the app speaks French when the browser does', async ({ browser }) => {
  const page = await browser.newPage({ locale: 'fr-FR' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Plus tard' })).toBeVisible();
  await page.close();
});

test('a game against the computer: your turn is marked, a win ends on an idea to try', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  // A Four in a row game saved one move before your win: three of yours along the bottom row.
  await page.evaluate(() => {
    const board = Array(42).fill(-1);
    for (const cell of [35, 36, 37]) board[cell] = 0;
    for (const cell of [28, 29, 30]) board[cell] = 1;
    const state = { game: 'four', board, last: 30, line: null, turn: 0, winner: null, plies: 6 };
    localStorage.setItem('freetime.play.four', JSON.stringify({ state, secrets: [null, null], level: 1, humanFirst: true }));
  });
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await page.locator('.game-tile-four').getByRole('button', { name: 'Computer' }).click();

  const game = page.getByRole('dialog', { name: 'Four in a row' });
  await expect(game.locator('.game-status.mine')).toContainText('Your turn');
  await expect(game.getByRole('button', { name: 'Game sounds' })).toHaveAttribute('aria-pressed', 'false');

  await game.getByRole('button', { name: 'Column 4' }).click();
  await expect(game.locator('.game-status')).toContainText('You won!');
  await expect(game.locator('.game-status.mine')).toHaveCount(0);
  const idea = game.locator('.game-idea');
  await expect(idea).toBeVisible();
  await expect(idea.locator('strong')).not.toBeEmpty();
  await expect(idea.getByRole('button', { name: 'Try it' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the puzzles of the day: solve both, and they stay solved with their time', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  const section = page.locator('.puzzles');
  await expect(section.getByRole('heading', { name: 'Games of the day' })).toBeVisible();
  const number = Number((await section.locator('.puzzle-card .mini-sub').first().textContent()).replace('#', ''));

  // The answers, from the puzzles the app ships (their solver is the generator's).
  const answers = await page.evaluate(async (n) => {
    const { DAYS } = await import('/js/puzzles/days.js');
    const L = await import('/js/puzzles/logic.js');
    const [path, zones] = DAYS[(n - 1) % DAYS.length];
    return { path: L.pathSolutions(L.decode('path', path), 1)[0], zones: L.zonesSolutions(L.decode('zones', zones), 1)[0] };
  }, number);

  await section.getByRole('button', { name: 'Play: Zones of the day' }).click();
  const zones = page.getByRole('dialog', { name: 'Zones of the day' });
  for (const c of answers.zones) {
    const cell = zones.locator(`[data-cell="${c}"]`);
    await cell.click(); // a cross
    await cell.click(); // a star
  }
  await expect(zones.locator('.game-status')).toContainText('Solved in');
  await zones.getByRole('button', { name: 'Close', exact: true }).last().click();

  await section.getByRole('button', { name: 'Play: Path of the day' }).click();
  const path = page.getByRole('dialog', { name: 'Path of the day' });
  for (const c of answers.path) await path.locator(`[data-cell="${c}"]`).click();
  await expect(path.locator('.game-status')).toContainText('Solved in');
  await path.getByRole('button', { name: 'Close', exact: true }).last().click();

  await expect(section.locator('.puzzle-card.done')).toHaveCount(2);
  await expect(section.getByRole('button', { name: 'Share my time' })).toHaveCount(2);
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await expect(page.locator('.puzzles .puzzle-card.done')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('guess the activity: five photos, the right titles score, and the round is kept', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  const section = page.locator('.puzzles');
  await section.getByRole('button', { name: 'Play: Guess the activity' }).click();
  const game = page.getByRole('dialog', { name: 'Guess the activity' });
  await expect(game.locator('.guess-choice')).toHaveCount(4);
  // Today's answers, from the same command the window used.
  const answers = await page.evaluate(async () => {
    const { api } = await import('/js/api.js');
    const { photoCredits } = await import('/js/photos.js');
    return (await api.guessRound(Object.keys(photoCredits()))).map((r) => r.choices[r.answer]);
  });
  for (const [i, title] of answers.entries()) {
    await game.locator('.guess-choice', { hasText: title }).click();
    await expect(game.locator('.guess-verdict')).toContainText('+');
    await game.getByRole('button', { name: i === answers.length - 1 ? 'See my score' : 'Next photo' }).click();
  }
  await expect(game.locator('.game-status')).toContainText('/50');
  await expect(game.locator('.guess-recap-row')).toHaveCount(5);
  await game.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(section.locator('.puzzle-card.done')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the problem of the day: a wrong move is undone, the winning line solves it', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  const section = page.locator('.puzzles');
  const number = Number((await section.locator('.puzzle-card .mini-sub').first().textContent()).replace('#', ''));
  // The winning line against the computer's defence, worked out with the app's own modules.
  const plan = await page.evaluate(async (n) => {
    const { problemOf } = await import('/js/puzzles/problem.js');
    const P = await import('/js/puzzles/problems.js');
    const { play } = await import('/js/play/rules.js');
    const p = problemOf(n);
    let state = p.state;
    const mine = [];
    for (let left = p.n; left > 0 && state.winner === null; left--) {
      const m = P.winningMoves(state, p.player, left, 1)[0];
      mine.push(m);
      state = play(state, p.player, m).state;
      if (state.winner !== null) break;
      state = play(state, state.turn, P.bestDefence(state, p.player, left - 1)).state;
    }
    const wrong = P.winningMoves(p.state, p.player, p.n);
    const { legalMoves } = await import('/js/play/rules.js');
    const bad = legalMoves(p.state, p.player).find((m) => !wrong.some((w) => JSON.stringify(w) === JSON.stringify(m)));
    return { game: p.game, mine, bad };
  }, number);
  await section.getByRole('button', { name: 'Play: Problem of the day' }).click();
  const game = page.getByRole('dialog', { name: 'Problem of the day' });
  const playMove = async (m) => {
    if (plan.game === 'four') await game.getByRole('button', { name: `Column ${m.col + 1}`, exact: true }).click();
    else {
      await game.locator(`[data-cell="${m.from}"]`).click();
      await game.locator(`[data-cell="${m.to}"]`).click();
      if (m.promo) await game.getByRole('button', { name: { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' }[m.promo], exact: true }).click();
    }
  };
  if (plan.bad) {
    await playMove(plan.bad);
    await expect(game.locator('.game-status')).toContainText('Not the winning move');
    await expect(game.locator('.game-status.mine')).toBeVisible({ timeout: 5000 });
  }
  for (const m of plan.mine) {
    await expect(game.locator('.game-status.mine')).toBeVisible({ timeout: 5000 });
    await playMove(m);
  }
  await expect(game.locator('.game-status')).toContainText('Solved in', { timeout: 5000 });
  await game.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(section.locator('.puzzle-card.done')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the classics: reversi, awalé and ultimate tic-tac-toe play against the computer', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  for (const [id, name] of [['reversi', 'Reversi'], ['awale', 'Awalé'], ['ultimate', 'Ultimate tic-tac-toe']]) {
    await page.locator(`.game-tile-${id}`).getByRole('button', { name: 'Computer' }).click();
    const game = page.getByRole('dialog', { name });
    for (let i = 0; i < 3; i++) {
      await expect(game.locator('.game-status.mine')).toBeVisible({ timeout: 8000 });
      await game.locator('button:not([disabled])[data-cell]').first().click();
    }
    await expect(game.locator('.game-status.mine')).toBeVisible({ timeout: 8000 });
    await game.getByRole('button', { name: 'Close', exact: true }).click();
  }
  expect(errors).toEqual([]);
});

test('variants: a smaller dots and boxes, and the swap opening of giant tic-tac-toe', async ({ page }) => {
  const errors = trackErrors(page);
  await openDiscover(page);
  await page.getByRole('button', { name: 'Games', exact: true }).click();

  await page.locator('.game-tile-dots').getByRole('button', { name: 'Computer' }).click();
  const dots = page.getByRole('dialog', { name: 'Dots and boxes' });
  await dots.getByRole('radio', { name: '3 × 3' }).click();
  await expect(dots.locator('.dot-line')).toHaveCount(24);
  await expect(dots.getByRole('radio', { name: '3 × 3' })).toHaveAttribute('aria-checked', 'true');
  await dots.getByRole('button', { name: 'Close', exact: true }).click();

  await page.locator('.game-tile-gomoku').getByRole('button', { name: 'Computer' }).click();
  const go = page.getByRole('dialog', { name: 'Giant tic-tac-toe' });
  await go.getByRole('radio', { name: 'Swap' }).click();
  // Whoever opens, the three stones get placed and someone chooses; then the game goes on.
  await expect(go.locator('.game-status.mine')).toBeVisible({ timeout: 8000 });
  for (let i = 0; i < 6 && !(await go.locator('.go-choose').count()); i++) {
    if (await go.locator('.game-status.mine').count()) await go.locator('.go-cell:not([disabled])').nth(40 + i).click();
    await page.waitForTimeout(700);
  }
  if (await go.locator('.go-choose').count()) await go.getByRole('button', { name: 'Take the two stones' }).click();
  await expect(go.locator('.go-choose')).toHaveCount(0, { timeout: 8000 });
  expect(errors).toEqual([]);
});

for (const supported of [true, false]) {
  test(`tower duels are followed live on their own channel, ${supported ? 'when' : 'never unless'} the server has them`, async ({ page }) => {
    // Signed in, with a stand-in for the live connection that notes which tables each channel asks for.
    await page.route('**/web-auth.js', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `export function createClient() {
        const session = { access_token: 'TOKEN', user: { id: 'me' } };
        window.channels = {};
        return {
          auth: { onAuthStateChange: (cb) => cb('SIGNED_IN', session), getSession: async () => ({ data: { session }, error: null }) },
          removeChannel: async () => {},
          channel(name) {
            const c = { on: (_, { table }) => { (window.channels[name] ??= []).push(table); return c; }, subscribe: () => c };
            return c;
          },
        };
      }`,
    }));
    const asked = [];
    await page.route('**/api/invoke', async (route) => {
      const { cmd } = route.request().postDataJSON();
      if (cmd !== 'tower_duels') return route.fulfill({ status: 400, json: { error: 'offline' } });
      asked.push(cmd);
      return route.fulfill({ json: { value: { supported, duels: [] }, patch: {} } });
    });
    await page.goto('/');
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    const channels = await page.evaluate(() => window.channels);
    expect(channels['freetime-me']).toContain('messages');
    expect(channels['freetime-me']).not.toContain('tower_duels');
    expect(channels['freetime-tower-me']).toEqual(supported ? ['tower_duels'] : undefined);
  });
}
