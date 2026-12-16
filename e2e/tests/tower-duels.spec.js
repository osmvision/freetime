// Ticket Tower duels, against a stand-in for the server: the page is signed in with a fake session, and the duel
// commands are answered here, by the same rules (logic.js). Nothing reaches a real server.

import { test, expect } from '@playwright/test';
import { simulate } from '../../desktop/ui/js/tower/logic.js';

test.describe.configure({ timeout: 90000 });
// After a reload, the service worker would serve the real web-auth.js from its cache: signed out.
test.use({ serviceWorkers: 'block' });

const SEED = 7;
const PRESSES = [85, 165, 236, 305, 379, 457, 530, 593, 670, 745, 799, 868, 936, 997, 1057, 1124, 1192, 1249, 1306, 1368, 1431];
const SAM = { id: '11111111-1111-4111-8111-111111111111', display_name: 'Sam', avatar_icon: 3, avatar_color: 2 };
const LOU = { id: '22222222-2222-4222-8222-222222222222', display_name: 'Lou', avatar_icon: 5, avatar_color: 4 };
const DUEL = '33333333-3333-4333-8333-333333333333';

const friend = (p) => ({
  user_id: p.id, display_name: p.display_name, avatar_icon: p.avatar_icon, avatar_color: p.avatar_color,
  state: 'friend', status_text: '', bio: '', online: false, free_until: null,
});

const duel = (over = {}) => ({
  id: DUEL, challenger: false, other: SAM, state: 'your_turn', rules: 1, opened: false,
  play_before: new Date(Date.now() + 3 * 86400000).toISOString(), my_score: null, their_score: null,
  record: { wins: 0, draws: 0, losses: 0 }, created_at: new Date().toISOString(), finished_at: null, ...over,
});

/**
 * A signed-in page. `server` holds the duels and what each command answers; `server.calls` lists the duel commands.
 * `server.live`: also the live connection, so `changed` below can send what the server would.
 * `server.down`: how many of the next calls to a command fail like a cut connection: { play_tower_duel: 1 }.
 */
async function signIn(page, server) {
  Object.assign(server, { calls: [], down: {}, supported: server.supported ?? true, signedIn: server.signedIn ?? true, ghost: server.ghost ?? PRESSES, duels: server.duels ?? [] });
  // Read again at each load of the page: `server.signedIn` can change before a reload.
  await page.route('**/web-auth.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `export function createClient() {
      const session = ${server.signedIn ? "{ access_token: 'TOKEN', user: { id: 'me' } }" : 'null'};
      const live = ${server.live === true};
      window.__tables = {};
      const channel = () => {
        const c = { on: (_, { table }, cb) => { (window.__tables[table] ??= []).push(cb); return c; }, subscribe: () => c };
        return c;
      };
      return {
        auth: { onAuthStateChange: (cb) => { if (live) cb('SIGNED_IN', session); }, getSession: async () => ({ data: { session }, error: null }) },
        channel,
        removeChannel: async () => {},
      };
    }`,
  }));
  const commands = {
    tower_duels: () => ({ supported: server.supported, duels: server.duels }),
    start_tower_round: () => ({ seed: SEED, rules: 1 }),
    create_tower_duel: ({ presses, seed }) => {
      const { score, height, perfects } = simulate(seed, presses);
      server.duels = [duel({ challenger: true, state: 'waiting', my_score: score }), ...server.duels];
      return { id: DUEL, score, height, perfects };
    },
    open_tower_duel: () => {
      server.duels = server.duels.map((d) => ({ ...d, opened: true, play_before: new Date(Date.now() + 600000).toISOString() }));
      return { seed: SEED, rules: 1, ghost: server.ghost, score_to_beat: simulate(SEED, server.ghost).score, play_before: new Date(Date.now() + 600000).toISOString() };
    },
    play_tower_duel: ({ presses }) => {
      const mine = simulate(SEED, presses);
      const theirs = simulate(SEED, server.ghost).score;
      const record = { wins: 2 + (mine.score > theirs), draws: 1 + (mine.score === theirs), losses: 1 + (mine.score < theirs) };
      server.duels = server.duels.map((d) => ({ ...d, state: 'done', my_score: mine.score, their_score: theirs, record, play_before: null }));
      return { score: mine.score, height: mine.height, perfects: mine.perfects, their_score: theirs, status: 'done' };
    },
    drop_tower_duel: () => {
      server.duels = server.duels.map((d) => ({ ...d, state: d.challenger ? 'cancelled' : 'declined', play_before: null }));
      return null;
    },
    tower_duel_runs: () => {
      const run = (presses) => ({ presses, ...simulate(SEED, presses) });
      return { seed: SEED, rules: 1, mine: run(PRESSES.slice(0, 9)), theirs: run(PRESSES) };
    },
    social_overview: () => ({ friends: [friend(SAM), friend(LOU)], conversations: [] }),
    my_matches: () => [],
    my_duels: () => [],
    invites: () => [],
  };
  await page.route(/supabase\.co/, (route) => route.abort());
  await page.route('**/api/invoke', async (route) => {
    const { cmd, args } = route.request().postDataJSON();
    if (!commands[cmd]) {
      // Without the fake session: freetime-web would pass it on to the real account server. This way every command
      // that needs an account stops on this machine ("Sign in to use this feature").
      const { authorization, ...headers } = route.request().headers();
      return route.continue({ headers });
    }
    if (cmd.includes('tower') && cmd !== 'tower_duels') server.calls.push({ cmd, args });
    if (server.down[cmd] > 0) {
      server.down[cmd] -= 1;
      if (server.arrives) commands[cmd](args); // the request got there, only the answer was lost
      return route.fulfill({ status: 502, json: { error: 'network error: connection failed' } });
    }
    if (server.refuse?.[cmd]) return route.fulfill({ status: 400, json: { error: server.refuse[cmd] } });
    return route.fulfill({ json: { value: commands[cmd](args), patch: {} } });
  });
}

async function openGames(page, server, { skip = 'Skip for now', games = 'Games' } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install();
  await signIn(page, server);
  await page.goto('/');
  await page.getByRole('button', { name: skip }).click();
  await expect(page.locator('.coupon')).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: games, exact: true }).click();
  await expect(page.locator('.tower-promo')).toBeVisible();
  return errors;
}

const tower = (page) => page.locator('.tower-window');
const matches = (page) => page.locator('.matches');
const phase = (page) => page.locator('.tower').getAttribute('data-phase');
const stopClock = async (page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
const called = (server, cmd) => server.calls.filter((c) => c.cmd === cmd);

/** Drops the tickets at these steps of the round that just started. */
async function drop(page, presses, from = 0) {
  let at = Math.round((from * 1000) / 60);
  for (const tick of presses) {
    const ms = Math.round((tick * 1000) / 60);
    await page.clock.runFor(ms - at);
    at = ms;
    await page.keyboard.press('Space');
  }
}

async function passCountdown(page) {
  for (let i = 0; i < 200 && (await phase(page)) === 'count'; i++) await page.clock.runFor(16);
  expect(await phase(page)).toBe('play');
}

/** Ends the round quickly, by dropping every ticket too early. */
async function miss(page) {
  for (let i = 0; i < 40 && (await phase(page)) === 'play'; i++) {
    await page.clock.runFor(320);
    await page.keyboard.press('Space');
  }
  expect(await phase(page)).toBe('over');
}

/** Opens the duel waiting in the list and starts it. */
async function startAnswer(page) {
  await matches(page).getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Open and play' }).click();
  await expect(tower(page).getByRole('button', { name: 'Start' })).toBeFocused();
  await stopClock(page);
  await page.keyboard.press('Enter');
}

test('tower duel: pick a friend, play the round the server gives, then send it', async ({ page }) => {
  const server = {};
  const errors = await openGames(page, server);
  await page.locator('.tower-promo').getByRole('button', { name: 'Challenge a friend' }).click();
  await page.getByRole('dialog', { name: 'Challenge a friend' }).getByRole('button', { name: 'Challenge' }).first().click();
  const game = tower(page);
  await expect(game).toContainText('Sam gets exactly the same tickets.');
  await expect(game.getByRole('button', { name: 'Slower' })).toHaveCount(0);
  await stopClock(page);
  await game.getByRole('button', { name: 'Start' }).click();
  await drop(page, PRESSES);
  expect(called(server, 'create_tower_duel')).toHaveLength(0);
  await page.clock.runFor(1500);
  const { score } = simulate(SEED, PRESSES);
  await expect(game.locator('.tower-total')).toHaveText(`${score} points`);
  await expect(game.getByRole('button', { name: 'Send to Sam' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.locator('.tower-verdict')).toHaveText('Sent to Sam');
  expect(called(server, 'create_tower_duel').map((c) => c.args)).toEqual([{ opponent: SAM.id, presses: PRESSES, seed: SEED, rules: 1 }]);
  await expect(game.locator('.game-idea').getByRole('button', { name: 'Try it' })).toBeVisible();
  await page.clock.resume();
  await game.getByRole('button', { name: 'Done' }).click();

  // It waits for Sam, and can be taken back.
  const row = matches(page).locator('.duel-waiting');
  await expect(row).toContainText('hasn’t played yet');
  await row.getByRole('button', { name: 'Take back' }).click();
  await expect(matches(page).locator('.duel-cancelled')).toContainText('Cancelled');
  expect(errors).toEqual([]);
});

for (const [name, presses, verdict, record] of [
  ['lost', PRESSES.slice(0, 4), 'Sam takes this one', '2 won · 1 drawn · 2 lost'],
  ['tied', PRESSES, 'It’s a tie!', '2 won · 2 drawn · 1 lost'],
  ['won', PRESSES, 'You won!', '3 won · 1 drawn · 1 lost'],
]) {
  test(`tower duel: the list opens nothing, and an answer can be ${name}`, async ({ page }) => {
    const server = { duels: [duel()], ghost: name === 'won' ? PRESSES.slice(0, 6) : PRESSES };
    const errors = await openGames(page, server);
    const row = matches(page).locator('.duel-your_turn');
    await expect(row).toContainText('One try, and 10 minutes once you open it');
    await row.getByRole('button', { name: 'Play', exact: true }).click();
    const note = page.locator('.tower-note-window');
    await expect(note).toContainText('You have one try.');
    await expect(note).toContainText('Once you open it, you have 10 minutes to play.');
    await note.getByRole('button', { name: 'Not now' }).click();
    expect(server.calls).toEqual([]);

    await startAnswer(page);
    expect(called(server, 'open_tower_duel')).toHaveLength(1);
    const game = tower(page);
    const toBeat = simulate(SEED, server.ghost).score;
    await expect(game.locator('.tower-rival')).toHaveText(`Sam${toBeat}to beat`);
    await drop(page, presses);
    if (name === 'won') await expect(game.locator('.game-status')).not.toHaveText('');
    if (name === 'lost') await miss(page);
    await page.clock.runFor(1500);
    await expect(game.locator('.tower-verdict')).toHaveText(verdict);
    const [sent] = called(server, 'play_tower_duel');
    const mine = simulate(SEED, sent.args.presses).score;
    await expect(game.locator('.tower-total')).toHaveText(`${mine} – ${toBeat}`);
    await expect(game.locator('.tower-seats.still .tower-score')).toHaveText([String(mine), String(toBeat)]);
    await expect(game.locator('.tower-stamp')).toHaveCount(name === 'tied' ? 0 : 1);
    await expect(game.locator('.tower-record')).toContainText(record);
    await expect(game.getByRole('button', { name: 'Rematch' })).toBeFocused();
    await expect(game.locator('.game-idea')).toBeVisible();

    // Finished: the towers can be seen again.
    await page.clock.resume();
    await page.keyboard.press('Escape');
    await matches(page).getByRole('button', { name: 'See the towers' }).click();
    await expect(tower(page).locator('.tower-seats.still canvas')).toHaveCount(2);
    expect(errors).toEqual([]);
  });
}

test('tower duel: one try, so a closed window goes on from the same step', async ({ page }) => {
  const server = { duels: [duel()] };
  await openGames(page, server);
  await startAnswer(page);
  await drop(page, PRESSES.slice(0, 5));
  await page.clock.runFor(200);
  const before = await tower(page).locator('.tower-score').textContent();
  await page.keyboard.press('Escape');
  await page.clock.resume();
  expect(called(server, 'play_tower_duel')).toHaveLength(0);

  // Even after a reload.
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  const row = matches(page).locator('.duel-your_turn');
  await expect(row).toContainText('min left');
  await expect(row.getByRole('button', { name: 'Decline' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Continue' }).click();
  await expect(tower(page).locator('.tower-score')).toHaveText(before);
  await expect(tower(page).getByRole('button', { name: 'Continue' })).toBeVisible();
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('freetime.tower.unsent'))[0]);
  expect(kept.presses).toEqual(PRESSES.slice(0, 5));
  await stopClock(page);
  await tower(page).getByRole('button', { name: 'Continue' }).click();
  await passCountdown(page);
  await drop(page, PRESSES.slice(5), kept.tick);
  await page.clock.runFor(1500);
  const [sent] = called(server, 'play_tower_duel');
  expect(sent.args.presses.slice(0, 5)).toEqual(PRESSES.slice(0, 5));
  expect(simulate(SEED, sent.args.presses).height).toBeGreaterThan(5);
});

test('tower duel: a cut connection keeps the round, which is sent again or found already there', async ({ page }) => {
  const server = { duels: [duel()] };
  const errors = await openGames(page, server);
  server.down = { play_tower_duel: 2 };
  await startAnswer(page);
  await drop(page, PRESSES.slice(0, 3));
  await miss(page);
  await page.clock.runFor(1500);
  const game = tower(page);
  await expect(game.locator('.tower-verdict')).toHaveText('Not sent yet');
  await expect(game.locator('.tower-trouble')).toContainText('Check your connection');
  await game.getByRole('button', { name: 'Send again' }).click();
  await expect.poll(() => called(server, 'play_tower_duel').length).toBe(2);
  await page.clock.resume();
  await page.keyboard.press('Escape');

  // Still there after a reload; this time it gets through.
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  const row = matches(page).locator('.duel-your_turn');
  await expect(row).toContainText('Not sent yet');
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'Send again' }).click();
  await expect(tower(page).locator('.tower-verdict')).toHaveText('Sam takes this one');
  const sent = called(server, 'play_tower_duel');
  expect(sent[2].args).toEqual(sent[0].args);
  await page.keyboard.press('Escape');
  await expect(matches(page)).not.toContainText('Not sent yet');

  // A challenge that arrived although its answer was lost: no second one, and no error.
  server.duels = [];
  server.arrives = true;
  server.down = { create_tower_duel: 1 };
  await page.locator('.tower-promo').getByRole('button', { name: 'Challenge a friend' }).click();
  await page.getByRole('dialog', { name: 'Challenge a friend' }).getByRole('button', { name: 'Challenge' }).first().click();
  await expect(game.getByRole('button', { name: 'Start' })).toBeVisible();
  await stopClock(page);
  await game.getByRole('button', { name: 'Start' }).click();
  await miss(page);
  await page.clock.runFor(1500);
  await game.getByRole('button', { name: 'Send to Sam' }).click();
  await expect(game.locator('.tower-verdict')).toHaveText('Not sent yet');
  server.refuse = { create_tower_duel: 'a duel starts from your latest duel round: play a new one' };
  await game.getByRole('button', { name: 'Send again' }).click();
  await expect(game.locator('.tower-verdict')).toHaveText('Sent to Sam');
  expect(errors).toEqual([]);
});

/** A change to a duel, as the live connection tells it. */
async function changed(page, eventType, row) {
  await page.waitForFunction(() => window.__tables?.tower_duels?.length);
  await page.evaluate((change) => window.__tables.tower_duels.forEach((cb) => cb(change)), { eventType, new: { id: DUEL, ...row } });
}

test('tower duel: a challenge and an answer are announced, with a way there', async ({ page }) => {
  const server = { live: true, duels: [] };
  const errors = await openGames(page, server);
  const card = page.locator('.game-invite-toast');

  server.duels = [duel()];
  await changed(page, 'INSERT', { challenger: SAM.id, opponent: 'me', status: 'open' });
  await expect(card).toContainText('Sam invites you to play');
  await expect(card).toContainText('Ticket Tower');
  await card.getByRole('button', { name: 'View invitation' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator(`#tower-invite-${DUEL}`)).toBeFocused();
  expect(called(server, 'open_tower_duel'), 'looking at it opens nothing').toHaveLength(0);

  // You answered it yourself: nothing to announce.
  await changed(page, 'UPDATE', { challenger: SAM.id, opponent: 'me', status: 'done' });
  // Yours was opened, then played: only the end is announced.
  server.duels = [duel({ challenger: true, state: 'done', my_score: 12, their_score: 9, play_before: null })];
  await changed(page, 'UPDATE', { challenger: 'me', opponent: SAM.id, status: 'open' });
  await changed(page, 'UPDATE', { challenger: 'me', opponent: SAM.id, status: 'done' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('Sam played your duel');
  await card.getByRole('button', { name: 'See the result' }).click();
  await expect(page.locator(`#tower-invite-${DUEL}`)).toContainText('You won');
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('tower duel: nothing is announced when invitations are off', async ({ page }) => {
  const server = { live: true, duels: [duel()] };
  await openGames(page, server);
  await page.evaluate(async () => (await import('./js/api.js')).api.setNotifyInvites(false));
  await changed(page, 'INSERT', { challenger: SAM.id, opponent: 'me', status: 'open' });
  await page.clock.runFor(2000);
  await expect(page.locator('.game-invite-toast')).toHaveCount(0);
});

test('tower duel: finished duels can be removed, one by one or all at once', async ({ page }) => {
  const over = (n, extra) => duel({ id: DUEL.replace('3', n), state: 'done', my_score: 12, their_score: 9, play_before: null, ...extra });
  const server = { duels: [duel(), over('4'), over('5', { other: LOU }), over('6', { other: LOU })] };
  await openGames(page, server);
  const group = matches(page).locator('.duel-group', { hasText: 'Finished tower duels' });
  await expect(group.locator('.duel')).toHaveCount(3);
  await group.locator('.duel').first().getByRole('button', { name: 'Remove this duel from your list' }).click();
  await expect(group.locator('.duel')).toHaveCount(2);

  // Still gone after a reload, and a duel that ends later still shows.
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await expect(group.locator('.duel')).toHaveCount(2);

  await group.getByRole('button', { name: 'Clear history' }).click();
  await expect(group.locator('.duel'), 'the first click only asks').toHaveCount(2);
  // The list refreshes in between: the question stays.
  await page.evaluate(() => { document.querySelector('.duel-group .armed').id = 'before'; document.dispatchEvent(new CustomEvent('tower-duels-changed')); });
  await expect(page.locator('#before')).toHaveCount(0);
  await expect(group.locator('.armed')).toHaveText('Click again to clear the history');
  // Left alone, it stops asking.
  await page.clock.runFor(4100);
  await expect(group.locator('.armed')).toHaveCount(0);
  await group.getByRole('button', { name: 'Clear history' }).click();
  await group.getByRole('button', { name: 'Click again to clear the history' }).click();
  await expect(group).toHaveCount(0);
  await expect(matches(page).locator('.duel-your_turn'), 'a duel to play stays').toHaveCount(1);

  server.duels = [over('7'), ...server.duels];
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('tower-duels-changed')));
  await expect(group.locator('.duel')).toHaveCount(1);
});

test('tower duel: too late to send, declined and expired', async ({ page }) => {
  const server = { duels: [duel(), duel({ id: DUEL.replace('3', '4'), other: LOU, state: 'expired', play_before: null }), duel({ id: DUEL.replace('3', '5'), other: LOU, challenger: true, state: 'declined', my_score: 12, play_before: null })] };
  await openGames(page, server);
  const list = matches(page);
  await expect(list.locator('.duel-expired')).toContainText('Expired');
  await expect(list.locator('.duel-declined')).toContainText('They said no');
  server.refuse = { play_tower_duel: 'this duel is over' };
  await startAnswer(page);
  await miss(page);
  await page.clock.runFor(1500);
  await expect(tower(page).locator('.tower-verdict')).toHaveText('This round can’t be sent');
  await expect(tower(page).locator('.tower-trouble')).toContainText('this duel is over');
  await expect(tower(page).getByRole('button', { name: 'Send again' })).toHaveCount(0);
  await page.clock.resume();
  await page.keyboard.press('Escape');

  server.duels = [duel()];
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('tower-duels-changed')));
  await list.getByRole('button', { name: 'Decline' }).click();
  await expect(list.locator('.duel-declined')).toContainText('You said no');
});

test('tower duel: hidden without a trace when the server doesn’t have them, fails, or nobody is signed in', async ({ page }) => {
  const server = { supported: false };
  const errors = await openGames(page, server);
  const promo = page.locator('.tower-promo');
  const gone = async () => {
    await expect(promo.getByRole('button')).toHaveText(['Play', 'Two players']);
    await expect(matches(page)).toBeHidden();
    await expect(page.locator('.toast.error')).toHaveCount(0);
  };
  await page.waitForTimeout(500);
  await gone();
  await page.locator('.nav-item[data-view="friends"]').click();
  await page.getByRole('tab', { name: 'Friends' }).click();
  await expect(page.getByRole('button', { name: 'Challenge Sam to a quiz duel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Challenge Sam to Ticket Tower' })).toHaveCount(0);

  // The list can't be read.
  server.down = { tower_duels: 99 };
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await page.waitForTimeout(500);
  await gone();

  // Nobody is signed in: the server isn't even asked.
  server.down = {};
  server.supported = true;
  server.signedIn = false;
  let asked = 0;
  page.on('request', (r) => { if (r.postData()?.includes('tower_duels')) asked += 1; });
  await page.reload();
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await page.waitForTimeout(500);
  await gone();
  expect(asked).toBe(0);

  // Solo is what it always was.
  await promo.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(tower(page).getByRole('button', { name: 'Slower' })).toBeVisible();
  expect(server.calls).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe('in French, on a phone', () => {
  test.use({ locale: 'fr-FR', viewport: { width: 390, height: 844 }, hasTouch: true });

  test('tower duel: everything fits, by touch, from the friends page too', async ({ page }) => {
    const server = { duels: [duel()] };
    const errors = await openGames(page, server, { skip: /Passer|Plus tard/, games: 'Jeux' });
    const row = matches(page).locator('.duel-your_turn');
    await expect(row).toContainText('Un seul essai, et 10 minutes une fois ouvert');
    for (const b of await row.getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await row.getByRole('button', { name: 'Jouer' }).tap();
    await page.getByRole('button', { name: 'Ouvrir et jouer' }).tap();
    const start = tower(page).locator('.tower-card .btn.primary');
    await expect(start).toBeInViewport();
    await stopClock(page);
    await start.tap();
    for (let i = 0; i < 40 && (await phase(page)) === 'play'; i++) {
      await page.clock.runFor(320);
      await page.locator('.tower-seats').first().tap();
    }
    await page.clock.runFor(2000);
    await expect(tower(page).locator('.tower-verdict')).toHaveText('Sam gagne cette fois');
    await expect(tower(page).getByRole('button', { name: 'Revanche' })).toBeInViewport();
    const wide = await page.evaluate(() => document.querySelector('.tower-window').scrollWidth - document.querySelector('.tower-window').clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.clock.resume();
    await page.keyboard.press('Escape');
    server.duels = [];
    await page.locator('.nav-item[data-view="friends"]').click();
    await page.getByRole('tab', { name: 'Amis' }).tap();
    await page.getByRole('button', { name: 'Défier Sam à la Tour de tickets' }).tap();
    await expect(tower(page)).toContainText('aura exactement les mêmes tickets.');
    expect(errors).toEqual([]);
  });
});
