// The friends' feed, against a stand-in for the server: the page is signed in with a fake session, and the feed's
// commands are answered here. Nothing reaches a real server.

import { test, expect } from '@playwright/test';

test.describe.configure({ timeout: 90000 });
// After a reload, the service worker would serve the real web-auth.js from its cache: signed out.
test.use({ serviceWorkers: 'block' });

const SAM = '11111111-1111-4111-8111-111111111111';
const LOU = '22222222-2222-4222-8222-222222222222';

let number = 0;
const post = (over = {}) => ({
  id: ++number, author: SAM, display_name: 'Sam', avatar_icon: 3, avatar_color: 2, kind: 'pick', idea_id: 'idea:origami',
  title: 'Fold a paper crane', category: 'create', detail: '', created_at: new Date(Date.now() - 3600000).toISOString(),
  own: false, mine: [], counts: null, note: '', ...over,
});

/** `server`: { friends, supported, feed, fail }. `server.calls` lists the feed commands with their arguments. */
async function signIn(page, server) {
  Object.assign(server, { friends: 2, supported: true, feed: [], fail: 0, calls: [], ...server });
  await page.route('**/web-auth.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `export function createClient() {
      const session = { access_token: 'TOKEN', user: { id: 'me' } };
      return { auth: { onAuthStateChange: () => {}, getSession: async () => ({ data: { session }, error: null }) }, removeChannel: async () => {} };
    }`,
  }));
  const commands = {
    feed_options: () => ({ supported: server.supported, friends: server.supported ? server.friends : 0 }),
    friend_feed: () => server.feed,
    post_activity: ({ post: p }) => {
      const own = post({ own: true, author: 'me', display_name: 'Me', idea_id: p.idea_id, title: p.title, note: p.note, counts: {}, created_at: new Date().toISOString() });
      server.feed = [own, ...server.feed];
      return own.id;
    },
    share_post: () => 99,
    delete_post: ({ id }) => { server.feed = server.feed.filter((p) => p.id !== id); return null; },
    toggle_reaction: () => true,
    report_post: ({ id }) => { server.feed = server.feed.filter((p) => p.id !== id); return null; },
    block_user: () => null,
    support_is_admin: () => Boolean(server.admin),
    support_tickets: () => [],
    reported_posts: () => server.reported ?? [],
    decide_reported_post: ({ report }) => { server.reported = server.reported.filter((r) => r.id !== report); return null; },
    reported_people: () => server.people ?? [],
    decide_reported_person: ({ report }) => { server.people = server.people.filter((r) => r.id !== report); return null; },
    my_notices: () => server.notices ?? [],
    notices_seen: () => { server.notices = []; return null; },
    social_overview: () => ({ friends: [], conversations: [] }),
    my_matches: () => [], my_duels: () => [], invites: () => [], tower_duels: () => ({ supported: false, duels: [] }),
  };
  await page.route(/supabase\.co/, (route) => route.abort());
  await page.route('**/api/invoke', async (route) => {
    const { cmd, args } = route.request().postDataJSON();
    if (!commands[cmd]) {
      // Without the fake session: commands that need an account stop on this machine ("Sign in to use this feature").
      const { authorization, ...headers } = route.request().headers();
      return route.continue({ headers });
    }
    if (['post_activity', 'share_post', 'delete_post', 'toggle_reaction', 'report_post', 'block_user', 'decide_reported_post', 'decide_reported_person', 'notices_seen'].includes(cmd)) server.calls.push({ cmd, args });
    if (cmd === 'post_activity' && server.fail > 0) {
      server.fail -= 1;
      return route.fulfill({ status: 502, json: { error: 'network error: connection failed' } });
    }
    return route.fulfill({ json: { value: commands[cmd](args), patch: {} } });
  });
}

async function open(page, server, skip = 'Skip for now') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('popup', (popup) => popup.close().catch(() => {}));
  await signIn(page, server);
  await page.goto('/');
  await page.getByRole('button', { name: skip }).click();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  return errors;
}

/** Starts the first idea and stamps it, up to the answer to "How was it?". */
async function stamp(page, answer = 'Loved it') {
  await page.locator('.coupon').getByRole('button', { name: 'Start' }).first().click();
  await page.locator('.now-strip').getByRole('button', { name: 'I’m done' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  await dialog.getByRole('button', { name: 'Stamp it' }).click();
  await dialog.getByRole('button', { name: answer }).click();
  return dialog;
}

async function openFeed(page) {
  await page.getByRole('button', { name: 'Feed', exact: true }).click();
}

const posts = (server) => server.calls.filter((c) => c.cmd === 'post_activity').map((c) => c.args.post);

test('feed: after the stamp, a sentence for your friends, kept through a cut connection, and Undo', async ({ page }) => {
  const server = { fail: 1 };
  const errors = await open(page, server);
  const title = await page.locator('.coupon').getByRole('heading').first().textContent();
  const dialog = await stamp(page, 'Not for me');
  await expect(dialog.getByRole('heading', { name: 'Show your friends?' })).toBeVisible();
  await expect(dialog).toContainText('Seen by your 2 friends for 7 days');
  const note = dialog.getByRole('textbox', { name: 'Your sentence' });
  await expect(note).toBeFocused();
  await note.pressSequentially('Windy, but worth it');
  await page.keyboard.press('Enter');
  await expect(dialog.locator('.show-error')).toContainText('network error');
  await expect(note).toHaveValue('Windy, but worth it');
  await dialog.getByRole('button', { name: 'Post' }).click();
  await expect(dialog).toHaveCount(0);

  const [first, second] = posts(server);
  expect(second).toEqual(first); // the same number: the server never posts it twice
  expect(first).toMatchObject({ title, note: 'Windy, but worth it' });
  expect(first.client).toMatch(/^[0-9a-f-]{36}$/);

  await openFeed(page);
  await expect(page.locator('.feed-post').first()).toContainText('Windy, but worth it');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.feed-post')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('feed: with the keyboard alone, and an Enter held too long posts nothing by itself', async ({ page }) => {
  const server = {};
  await open(page, server);
  await page.locator('.coupon').getByRole('button', { name: 'Start' }).first().click();
  await page.locator('.now-strip').getByRole('button', { name: 'I’m done' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stamp your ticket' });
  await dialog.getByRole('button', { name: 'Stamp it' }).press('Enter');
  await expect(dialog.getByRole('button', { name: 'Loved it' })).toBeFocused();
  await page.keyboard.down('Enter');
  const note = dialog.getByRole('textbox', { name: 'Your sentence' });
  await expect(note).toBeFocused();
  await page.keyboard.down('Enter'); // the same press, repeating
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(note).toHaveValue('');
  expect(posts(server)).toEqual([]);
  await page.keyboard.type('All by keyboard');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Keep to myself' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(posts(server).map((p) => p.note)).toEqual(['All by keyboard']);
});

test('feed: keeping it to yourself posts nothing, and after three times it offers to stop asking', async ({ page }) => {
  const server = {};
  await open(page, server);
  for (let i = 0; i < 4; i++) {
    const dialog = await stamp(page);
    await expect(dialog.getByRole('heading', { name: 'Show your friends?' })).toBeVisible();
    const stop = dialog.getByRole('button', { name: 'Stop asking' });
    await expect(stop).toHaveCount(i < 3 ? 0 : 1);
    await (i < 3 ? dialog.getByRole('button', { name: 'Keep to myself' }) : stop).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Other picks' }).click();
    await expect(page.locator('.coupon').getByRole('button', { name: 'Start' }).first()).toBeEnabled({ timeout: 20000 });
  }
  // Never again, not even the small box after a 👍.
  const dialog = await stamp(page);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.share-prompt')).toHaveCount(0);
  expect(server.calls).toEqual([]);
});

for (const [why, server] of [['nobody to show it to', { friends: 0 }], ['a server without sentences', { supported: false }]]) {
  test(`feed: the stamp ends as before with ${why}`, async ({ page }) => {
    const errors = await open(page, server);
    const dialog = await stamp(page);
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.show-form')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('feed: what friends wrote, at most two a day each, and doing it too', async ({ page }) => {
  const hour = (n) => new Date(new Date().setHours(12, 0, 0, 0) - 86400000 - n * 60000).toISOString(); // all yesterday
  const server = { feed: [
    post({ note: 'Harder than it looks <b>really</b>', created_at: hour(0) }),
    post({ title: 'Two', created_at: hour(1) }), post({ title: 'Three', created_at: hour(2) }), post({ title: 'Four', created_at: hour(3) }),
    post({ author: LOU, display_name: 'Lou', idea_id: 'steam:570', title: 'Dota 2', category: 'game', created_at: hour(4) }),
  ] };
  const errors = await open(page, server);
  await openFeed(page);
  const cards = page.locator('.feed-post');
  await expect(cards).toHaveCount(3);
  await expect(cards.first().locator('.feed-note')).toHaveText('Harder than it looks <b>really</b>'); // as text, never as a page
  await expect(cards.last().getByRole('button', { name: 'Do it too' }), 'a game they may not own').toHaveCount(0);
  await page.getByRole('button', { name: '2 more from Sam' }).click();
  await expect(cards).toHaveCount(5);

  await cards.first().getByRole('button', { name: 'Fire' }).click();
  await expect(cards.first().getByRole('button', { name: 'Fire' })).toHaveAttribute('aria-pressed', 'true');
  await cards.first().getByRole('button', { name: 'Do it too' }).click();
  await expect(page.locator('.now-strip')).toContainText('In progress:');
  expect(errors).toEqual([]);
});

test('feed: its own tab after Discover, with a dot until you have seen what is new', async ({ page }) => {
  const server = { feed: [post({ note: 'New!' })] };
  const errors = await open(page, server);
  const tabs = page.locator('.nav .nav-item');
  await expect(tabs.nth(0)).toHaveText('Discover');
  await expect(tabs.nth(1)).toHaveText('Feed');
  const dot = page.locator('#feed-dot');
  await expect(dot).toBeVisible();
  await page.keyboard.press('Alt+6');
  await expect(page.getByRole('heading', { name: 'Feed', exact: true })).toBeVisible();
  await expect(page.locator('.feed-post')).toHaveCount(1);
  await expect(dot).toBeHidden();
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(800);
  await expect(dot, 'already seen').toBeHidden();
  await page.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Feed' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('feed: it offers to show the last thing you did, once', async ({ page }) => {
  const server = { feed: [post()] };
  const errors = await open(page, server);
  const dialog = await stamp(page);
  await page.keyboard.press('Escape'); // closed without an answer
  await expect(dialog).toHaveCount(0);
  await openFeed(page);
  const untold = page.locator('.feed-untold');
  await untold.getByRole('button', { name: 'Show your friends' }).click();
  await expect(page.locator('.show-window').getByRole('textbox')).toBeFocused();
  await page.keyboard.type('Told from the feed');
  await page.keyboard.press('Enter');
  await expect(page.locator('.feed-post').first()).toContainText('Told from the feed');
  await expect(page.locator('.feed-post').first()).toBeFocused();
  await page.waitForTimeout(500);
  await expect(untold, 'your friends know now').toHaveCount(0);
  expect(posts(server).map((p) => p.note)).toEqual(['Told from the feed']);
  expect(errors).toEqual([]);
});

test('feed: a reaction the server never heard of is taken back', async ({ page }) => {
  const server = { feed: [post()] };
  await open(page, server);
  await openFeed(page);
  await page.route('**/api/invoke', (route) => (route.request().postDataJSON().cmd === 'toggle_reaction'
    ? route.fulfill({ status: 502, json: { error: 'network error: connection failed' } }) : route.fallback()));
  const funny = page.locator('.feed-post').getByRole('button', { name: 'Funny' });
  await funny.click();
  await expect(page.locator('.toasts')).toContainText('network error');
  await expect(funny).toHaveAttribute('aria-pressed', 'false');
});

test('feed: reporting a friend’s post takes it away, then offers to block', async ({ page }) => {
  const server = { feed: [post({ title: 'A bad one' }), post({ own: true, author: 'me', title: 'Mine', counts: {} })] };
  const errors = await open(page, server);
  await openFeed(page);
  await expect(page.locator('.feed-post')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Report this post' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Report this post' }).click();
  const form = page.locator('.report-form');
  await form.getByRole('button', { name: 'Send report' }).click();
  expect(server.calls).toEqual([]);
  await form.getByRole('button', { name: 'Hate', exact: true }).click();
  await form.getByLabel('Details').fill('Read it');
  await form.getByRole('button', { name: 'Send report' }).click();
  await expect(form).toContainText('You won’t see this post again.');
  await form.getByRole('button', { name: 'Block Sam' }).click();
  await expect(page.locator('.feed-post')).toHaveCount(1);
  expect(server.calls.map((c) => c.cmd)).toEqual(['report_post', 'block_user']);
  expect(server.calls[0].args).toMatchObject({ reason: 'hate', details: 'Read it' });
  expect(errors).toEqual([]);
});

test('feed: an admin keeps or removes a reported post', async ({ page }) => {
  const reported = (id, over) => ({ id, reason: 'hate', details: 'Look', created_at: new Date().toISOString(), author_name: 'Sam', title: 'A bad one', note: 'ugh', still_there: true, ...over });
  const server = { admin: true, reported: [reported(1), reported(2, { title: 'A fine one' })] };
  const errors = await open(page, server);
  await page.getByRole('button', { name: /Tickets/ }).first().click();
  const box = page.locator('.reported');
  await box.locator('.ticket', { hasText: 'A bad one' }).getByRole('button', { name: 'Remove the post' }).click();
  await expect(box.locator('.ticket')).toHaveCount(1);
  await box.getByRole('button', { name: 'Keep the post' }).click();
  await expect(box.locator('.ticket')).toHaveCount(0);
  expect(server.calls.map((c) => c.args)).toEqual([{ report: 1, remove: true }, { report: 2, remove: false }]);
  expect(errors).toEqual([]);
});

test('an admin reads a report about a person, with the attached messages, and sends a warning', async ({ page }) => {
  const server = { admin: true, people: [{ id: 5, reason: 'harassment', details: 'Every day', name: 'Sam', messages: ['Something nasty'], created_at: new Date().toISOString() }] };
  const errors = await open(page, server);
  await expect(page.getByRole('button', { name: /Tickets/ }).first()).toContainText('1');
  await page.getByRole('button', { name: /Tickets/ }).first().click();
  const report = page.locator('.reported .ticket');
  await expect(report).toContainText('Something nasty');
  await report.getByRole('button', { name: 'Send a warning' }).click();
  await expect(report).toHaveCount(0);
  expect(server.calls.map((c) => c.args)).toEqual([{ report: 5, warn: true }]);
  expect(errors).toEqual([]);
});

test('the team’s decisions are shown once, with the reason', async ({ page }) => {
  const notice = (id, kind, title) => ({ id, kind, title, reason: 'hate', created_at: new Date().toISOString() });
  const server = { notices: [notice(3, 'post_removed', 'A run'), notice(4, 'report_kept', 'Fold a paper crane'), notice(9, 'not_known_yet', '')] };
  const errors = await open(page, server);
  const box = page.getByRole('dialog', { name: 'From the freetime team' });
  await expect(box.locator('article')).toHaveCount(2);
  await expect(box.locator('article').first()).toContainText('Your post was removed');
  await expect(box.locator('article').first()).toContainText('A run');
  await expect(box.locator('article').first()).toContainText('Reason given: Hate');
  await box.getByRole('button', { name: 'OK' }).click();
  await expect(box).toHaveCount(0);
  expect(server.calls).toEqual([{ cmd: 'notices_seen', args: { last: 4 } }]);
  await page.reload();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  await expect(box).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the web server only gets the saved data and the key a command needs', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('freetime.web.keys', JSON.stringify({ steam: 'STEAM-KEY', youtube: 'YOUTUBE-KEY' })));
  const sent = [];
  page.on('request', (r) => r.url().endsWith('/api/invoke') && sent.push(r.postDataJSON()));
  await open(page, {});
  const of = (cmd) => sent.filter((r) => r.cmd === cmd);
  await expect.poll(() => of('refresh').length).toBeGreaterThan(0);
  expect(of('refresh')[0].keys).toEqual({ set: ['steam', 'youtube'], youtube: 'YOUTUBE-KEY' });
  await page.getByRole('button', { name: /Feed/ }).first().click();
  await expect.poll(() => of('friend_feed').length).toBeGreaterThan(0);
  for (const r of of('friend_feed')) expect([r.state, r.keys]).toEqual([{}, { set: ['steam', 'youtube'] }]);
  expect(Object.keys(of('suggest')[0].state)).toContain('config');
  expect(sent.filter((r) => r.cmd !== 'refresh' && JSON.stringify(r).includes('-KEY'))).toEqual([]);
});

test('feed: from History, during the week, in a window of its own', async ({ page }) => {
  const server = {};
  const errors = await open(page, server);
  const dialog = await stamp(page);
  await dialog.getByRole('button', { name: 'Keep to myself' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Town', exact: true }).click();
  await page.getByRole('tab', { name: 'History' }).click();
  const show = page.locator('.entry-show').first();
  await show.click();
  const shown = page.locator('.show-window');
  const note = shown.getByRole('textbox', { name: 'Your sentence' });
  await expect(note).toBeFocused();
  // "r" and "s" are shortcuts elsewhere in the app.
  await note.pressSequentially('rs: see you there');
  await page.keyboard.press('Escape');
  await expect(shown).toHaveCount(0);
  await expect(show).toBeFocused();
  expect(posts(server)).toEqual([]);
  await show.click();
  await note.fill('Second try');
  await page.keyboard.press('Enter');
  await expect(shown).toHaveCount(0);
  expect(posts(server).map((p) => p.note)).toEqual(['Second try']);
  expect(errors).toEqual([]);
});

test.describe('in French, on a phone', () => {
  test.use({ locale: 'fr-FR', viewport: { width: 390, height: 844 }, hasTouch: true });
  test('feed: the last step and the cards fit', async ({ page }) => {
    const server = { feed: [post({ note: 'x'.repeat(200) }), post({ display_name: 'Un prénom vraiment très long' })] };
    await open(page, server, /Passer|Plus tard/);
    await page.locator('.coupon .coupon-actions .btn').first().click();
    await page.locator('.now-strip .btn').first().click();
    const dialog = page.locator('.stp-dialog');
    await dialog.getByRole('button', { name: 'Tamponner' }).click();
    await dialog.locator('.stp-choice').first().click();
    await expect(dialog.getByRole('heading', { name: 'Montrer à tes amis ?' })).toBeVisible();
    await expect(dialog).toContainText('Visible par tes 2 amis pendant 7 jours');
    for (const name of ['Publier', 'Garder pour moi']) {
      const box = await dialog.getByRole('button', { name }).boundingBox();
      expect(box.height, name).toBeGreaterThanOrEqual(44);
      expect(box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, `${name} is on screen`).toBe(true);
    }
    await dialog.getByRole('button', { name: 'Garder pour moi' }).click();
    await page.getByRole('button', { name: 'Fil', exact: true }).click();
    await expect(page.locator('.feed-post')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});
