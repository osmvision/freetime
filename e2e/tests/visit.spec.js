// The ranking and the towns of other people, against a stand-in for the server: the page is signed in with a fake
// session, and the commands of the ranking and the towns are answered here.

import { test, expect } from '@playwright/test';

test.describe.configure({ timeout: 90000 });
test.use({ serviceWorkers: 'block' });

const SAM = '11111111-1111-4111-8111-111111111111';
const LOU = '22222222-2222-4222-8222-222222222222';
const ME = '33333333-3333-4333-8333-333333333333';
const TITLE = 'a-title-nobody-else-may-see';

const row = (rank, user_id, display_name, points, me = false) => ({ rank, user_id, display_name, points, me, avatar_icon: rank, avatar_color: rank });

async function open(page, server) {
  Object.assign(server, { supported: true, towns: {}, sent: [], ...server });
  await page.route('**/web-auth.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `export function createClient() {
      const session = { access_token: 'TOKEN', user: { id: 'me' } };
      return { auth: { onAuthStateChange: () => {}, getSession: async () => ({ data: { session }, error: null }) }, removeChannel: async () => {} };
    }`,
  }));
  const commands = {
    visit_town: ({ userId }) => ({ supported: server.supported, sheet: server.towns[userId ?? ME] ?? null }),
    share_town: ({ sheet }) => { server.sent.push(sheet); server.towns[ME] = sheet; return null; },
    ranked_overview: ({ scope }) => ({
      season: '2026-12', days_left: 14, scope, points: 40, show_in_global: false, global_rank: null, global_players: 3,
      today: { quiz: 4, puzzles: 0, daily: 0, new_ideas: 0, challenge: 0, badges: 0, total: 4, uncapped: 4 },
      tier: { id: 'bronze', label: 'Bronze', from: 0, next: 50 },
      rows: [row(1, SAM, 'Sam', 90), row(2, ME, 'Me', 40, true), row(3, LOU, 'Lou', 10)],
    }),
    player_card: ({ userId }) => ({
      tier: { id: 'silver', label: 'Silver', from: 50, next: 150 },
      card: { id: userId, display_name: 'Sam', avatar_icon: 1, avatar_color: 1, me: false, friend: true, points: 90, stamped: 3, badges: [], best_streak: 1 },
    }),
    together_streaks: () => ({}), feed_options: () => ({ supported: true, friends: 2 }), friend_feed: () => [],
    social_overview: () => ({ friends: [], conversations: [] }),
    my_matches: () => [], my_duels: () => [], invites: () => [], tower_duels: () => ({ supported: false, duels: [] }),
  };
  await page.route(/supabase\.co/, (route) => route.abort());
  await page.route('**/api/invoke', async (route) => {
    const { cmd, args } = route.request().postDataJSON();
    if (commands[cmd]) return route.fulfill({ json: { value: commands[cmd](args), patch: {} } });
    const { authorization, ...headers } = route.request().headers();
    return route.continue({ headers });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  return errors;
}

const tab = (page, name) => page.getByRole('tab', { name, exact: true });

test('the ranking has its own tab, and every town in it can be visited, the empty ones too', async ({ page }) => {
  const cells = Array(112).fill(0);
  cells[0] = ['cafe', 2, 0];
  cells[1] = ['house', 4, 1];
  cells[2] = ['<b>new</b>', 1, 0]; // from a newer freetime, or worse
  const errors = await open(page, { towns: { [SAM]: { w: 14, h: 8, cells } } });
  await page.locator('[data-view="ranking"]').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ranking' })).toBeVisible();

  const visits = page.getByRole('button', { name: 'Visit their town' });
  await expect(visits).toHaveCount(2);
  await visits.first().click();
  const sams = page.getByRole('dialog', { name: 'Sam’s town' });
  await expect(sams.getByRole('listitem')).toHaveCount(2);
  await expect(sams.getByRole('listitem').first()).toContainText('House');
  await expect(sams.getByRole('button')).toHaveCount(1); // Close: nothing to build with
  await page.keyboard.press('Escape');
  await expect(sams).toHaveCount(0);

  await visits.last().click();
  await expect(page.getByRole('dialog', { name: 'Lou’s town' })).toContainText('Nothing to see here yet.');
  await page.keyboard.press('Escape');

  await page.locator('.board-row').first().click();
  await page.getByRole('dialog', { name: 'Sam' }).getByRole('button', { name: 'Visit their town' }).click();
  await expect(sams).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Your town', exact: true }).click();
  await expect(tab(page, 'Town')).toHaveAttribute('aria-selected', 'true');
  expect(errors).toEqual([]);
});

test('your town is shown only once you say so, follows your changes, and is taken back', async ({ page }) => {
  const server = {};
  await open(page, server);
  await page.evaluate(async (id) => {
    const { openTown, changeTown } = await import('/js/town/store.js');
    const R = await import('/js/town/rules.js');
    await openTown();
    await changeTown((t) => R.addEarned(t, [{ id, ts: 1765540000, kind: 'food', title: id, day: '2025-12-12' }]));
    await changeTown((t) => R.place(t, 0, 0, 'cafe'));
  }, TITLE);
  await page.locator('[data-view="history"]').click();
  const check = page.getByRole('checkbox', { name: 'Let people visit your town' });
  await expect(check).not.toBeChecked();
  expect(server.sent).toEqual([]);

  await check.click();
  await expect(check).toBeChecked();
  await expect(check).toBeEnabled();
  expect(server.sent).toHaveLength(1);
  expect(server.sent[0].cells[0]).toEqual(['cafe', 1, 0]);
  expect(JSON.stringify(server.sent)).not.toContain(TITLE);

  await page.getByRole('button', { name: 'Open your town' }).last().click();
  await page.getByRole('application', { name: 'Your town' }).press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => server.sent.length).toBe(2);

  // Another device showed its own town: this one never replaces it by itself.
  server.towns[ME] = { w: 3, h: 3, cells: Array(9).fill(0) };
  await tab(page, 'Badges').click();
  await tab(page, 'Town').click();
  await expect(page.getByText('The town they see comes from another device.')).toBeVisible();
  expect(server.sent).toHaveLength(2);
  await page.getByRole('button', { name: 'Show this one' }).click();
  await expect.poll(() => server.sent.length).toBe(3);

  await check.click();
  await expect(check).not.toBeChecked();
  await expect.poll(() => server.sent.at(-1)).toBeNull();
});

test('a server without the towns: no switch, and the ranking still works', async ({ page }) => {
  await open(page, { supported: false });
  await page.locator('[data-view="history"]').click();
  await expect(page.getByRole('button', { name: /your town/i }).first()).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Let people visit your town' })).toHaveCount(0);
  await page.keyboard.press('Alt+7');
  await expect(page.locator('.board-row')).toHaveCount(3);
});
