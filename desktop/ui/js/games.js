// Games: the daily quiz, quiz duels with friends, Ticket Tower, and two-player games (Four in a row, Giant
// tic-tac-toe, Draughts, Dots and boxes, Torpedoes, Chess) against the computer or a friend. A duel is 5
// questions for both players; the server picks them and keeps the score. Online games are checked
// move by move on the server with the same rules as the app (js/play/rules.js).

import { api } from './api.js';
import { avatar } from './avatars.js';
import { btn, emptyState, errText, fill, h, icon, pageHead, toast } from './dom.js';
import { openQuiz, quizBanner, quizCard, setDuelDot } from './quiz.js';
import { renderGameRanking } from './game-ranking.js';
import { renderPuzzles } from './puzzles/screen.js';
import { GAME_INFO, challenge, clockPicker, optionsPicker, playComputer, playOnline, savedClock, savedOptions } from './play/screen.js';
import { board } from './play/boards.js';
import { newGame, play } from './play/rules.js';
import { challengeToTower, friendOf, loadTowerDuels, towerDuelsAvailable, towerRows, towerTurns } from './tower/duels.js';
import { renderTower } from './tower/screen.js';

const DAY = 86400000;

let duelTurns = 0;
let matchTurns = 0;
let towerTurn = 0;

/** Refreshes the menu dot from your duels (quietly: signed out or offline means no dot). */
export async function refreshDuelDot() {
  try {
    const list = await api.myDuels();
    duelTurns = list.filter((d) => d.state === 'your_turn').length;
    return list;
  } catch {
    duelTurns = 0;
    return null;
  } finally {
    setDuelDot(duelTurns + matchTurns + towerTurn);
  }
}

/** Your Ticket Tower duels, or null when there are none to have (see tower/duels.js); counted in the same dot. */
async function refreshTowerDot() {
  const duels = await loadTowerDuels();
  towerTurn = towerTurns(duels);
  return duels;
}

/** The same for your games with friends. */
export async function refreshMatchDot() {
  try {
    const list = await api.myMatches();
    matchTurns = list.filter((m) => m.phase === 'your_turn'
      || (m.phase === 'waiting' && m.me === 1 && !m.b_moved)).length;
    return list;
  } catch {
    matchTurns = 0;
    return null;
  } finally {
    setDuelDot(duelTurns + matchTurns + towerTurn);
  }
}

export async function render(root, ctx, { invitation } = {}) {
  const quizBox = h('div', { class: 'games-quiz' });
  const puzzlesBox = h('section', { class: 'panel puzzles' });
  const towerBox = h('section', { class: 'panel tower-promo' });
  const duelsBox = h('section', { class: 'panel duels' });
  const matchesBox = h('section', { class: 'panel duels matches', hidden: true });
  const gamesBox = h('section', { class: 'panel play-games' });
  const rankingBox = h('section', { class: 'panel game-ranking' });
  fill(
    root,
    pageHead('Games', 'The quiz and the puzzles of the day, quiz duels, and games to play with a friend or the computer.',
      btn({ label: 'Game rankings', icon: 'trophy', small: true, onclick: () => rankingBox.querySelector('h2')?.focus() })),
    quizBox, puzzlesBox, towerBox, matchesBox, gamesBox, duelsBox, rankingBox,
  );
  renderPuzzles(puzzlesBox);
  renderTower(towerBox, { ready: () => towerDuelsAvailable() || loadTowerDuels(), onclick: () => towerChallenge(ctx) });
  renderGameRanking(rankingBox, ctx);
  const reloadMatches = () => renderMatches(matchesBox, ctx);
  renderQuiz(quizBox, ctx);
  const matches = renderMatches(matchesBox, ctx);
  renderGames(gamesBox, ctx, reloadMatches);
  const duels = renderDuels(duelsBox, ctx);
  if (invitation) {
    const kind = invitation.kind.replace('-done', '');
    await (kind === 'duel' ? duels : matches);
    const row = document.getElementById(`${kind}-invite-${invitation.id}`);
    if (!root.hidden && row) row.focus();
  }
}

/** "Challenge a friend" on the Ticket Tower panel: a friend, then a round, then it's sent. */
async function towerChallenge(ctx) {
  const going = new Set(((await loadTowerDuels()) ?? []).filter((d) => ['your_turn', 'waiting'].includes(d.state)).map((d) => d.other.id));
  pickFriend(ctx, 'Ticket Tower', (f) => challengeToTower(friendOf(f)), null, (f) => (going.has(f.user_id) ? 'A duel is already going' : null));
}

/** The menu dot for tower duels, without the page. */
export async function refreshTowerDuels(root, ctx) {
  const box = root.hidden ? null : root.querySelector('.matches');
  if (box) await renderMatches(box, ctx);
  else await refreshTowerDot();
  setDuelDot(duelTurns + matchTurns + towerTurn);
}

export function refreshGameList(root, ctx, kind) {
  if (kind === 'match') {
    const box = root.hidden ? null : root.querySelector('.matches');
    return box ? renderMatches(box, ctx) : refreshMatchDot();
  }
  const box = root.hidden ? null : root.querySelector('.duels:not(.matches)');
  return box ? renderDuels(box, ctx) : refreshDuelDot();
}

// ---------------------------------------------------------------- two-player games

function renderGames(box, ctx, reloadMatches) {
  const withFriend = async (id) => {
    const status = await api.accountStatus().catch(() => ({ signed_in: false }));
    if (!status.signed_in) {
      toast('Sign in to play with friends (Settings → Profile)', 'error', 5000);
      return;
    }
    let options = savedOptions(id);
    let clock = savedClock(id);
    // A variant, and turn by turn or live with a clock.
    const controls = () => [
      optionsPicker(id, options, (o) => {
        options = o;
        picker.replaceChildren(...controls());
      }),
      clockPicker(id, clock, (c) => {
        clock = c;
        picker.replaceChildren(...controls());
      }),
    ].filter(Boolean);
    const picker = h('div', { class: 'pick-options' }, controls());
    pickFriend(ctx, GAME_INFO[id].name, (f) => challenge(id, f, reloadMatches, options, clock), picker.childNodes.length ? picker : null);
  };
  fill(
    box,
    h('div', { class: 'duels-head' }, h('div', {}, h('h2', {}, 'Two-player games'), h('p', { class: 'hint' }, 'Play the computer right away, or a friend turn by turn: each plays when they like.'))),
    h(
      'ul',
      { class: 'game-tiles' },
      Object.entries(GAME_INFO).map(([id, g]) =>
        h(
          'li',
          { class: `game-tile game-tile-${id}` },
          preview(id),
          h('strong', {}, icon(g.icon), h('span', {}, g.name)),
          h('p', { class: 'game-tile-rule' }, g.rule),
          h(
            'div',
            { class: 'game-tile-actions' },
            btn({ label: 'Computer', icon: 'monitor', small: true, onclick: () => playComputer(id) }),
            btn({ label: 'A friend', icon: 'users', small: true, onclick: () => withFriend(id) }),
          ),
        ),
      ),
    ),
  );
}

/**
 * A small game under way, drawn by the game's own board (the real thing rather than a picture):
 * on the tile, it says at a glance what the game looks like. Not interactive.
 */
function preview(id) {
  const moves = {
    four: [3, 3, 2, 4, 4, 2, 1].map((col) => ({ col })),
    gomoku: [60, 61, 49, 72, 50, 71, 38, 39].map((cell) => ({ cell })),
    draughts: [],
    dots: [0, 5, 30, 31, 12, 1, 42, 7].map((line) => ({ line })),
    chess: [[52, 36], [12, 28], [62, 45], [1, 18], [61, 34]].map(([from, to]) => ({ from, to })),
    torpedoes: [],
    reversi: [19, 34, 42, 18, 33, 41, 26, 43].map((cell) => ({ cell })),
    awale: [2, 8, 5, 9, 1, 6].map((pit) => ({ pit })),
    ultimate: [4, 36, 2, 21, 32, 46, 11, 18].map((cell) => ({ cell })),
  }[id];
  let state = newGame(id, 0);
  for (const m of moves) state = play(state, state.turn, m).state;
  if (id === 'torpedoes') {
    const shots = [[{ c: 9, r: 'miss' }, { c: 27, r: 'hit' }, { c: 28, r: 'hit' }, { c: 45, r: 'miss' }, { c: 50, r: 'miss' }], []];
    state = { ...state, phase: 'play', ready: [true, true], shots, sunk: [[], []] };
  }
  const el = h('div', { class: `game-tile-preview preview-${id}`, 'aria-hidden': 'true' }, board(state, { me: 0, active: false, onMove: () => {}, taken: false }));
  el.inert = true;
  return el;
}

/** Your games with friends: your turn first. Hidden while there are none (or signed out). */
async function renderMatches(box, ctx) {
  const status = await api.accountStatus().catch(() => ({ signed_in: false }));
  if (!status.signed_in) {
    box.hidden = true;
    return;
  }
  const reload = () => renderMatches(box, ctx);
  const [matches, duels] = await Promise.all([refreshMatchDot(), refreshTowerDot()]);
  setDuelDot(duelTurns + matchTurns + towerTurn);
  const list = matches ?? [];
  const towers = towerRows(duels, reload);
  if (!list.length && !towers.turn.length && !towers.waiting.length && !towers.finished.length) {
    box.hidden = true;
    return;
  }
  const groups = [
    ['Your turn', list.filter((m) => m.phase === 'your_turn'), towers.turn],
    ['Waiting for them', list.filter((m) => m.phase === 'waiting'), towers.waiting],
    ['Finished', list.filter((m) => m.phase === 'over'), []],
  ].filter(([, items, rows]) => items.length || rows.length);
  box.hidden = false;
  fill(
    box,
    h('div', { class: 'duels-head' }, h('div', {}, h('h2', {}, 'Your games with friends'), h('p', { class: 'hint' }, 'With your friends, turn by turn. A game nobody plays for 7 days ends.'))),
    groups.map(([title, items, rows]) => (title === 'Finished' ? finishedGroup(items, reload) : h('div', { class: 'duel-group' }, h('h3', { class: 'duel-group-title' }, title), h('ul', { class: 'duel-list' }, rows, items.map((m) => matchRow(m, reload)))))),
    towers.finished.length ? finishedTowers(towers, reload) : null,
  );
}

// Finished games: the latest few, the rest a click away; each one (or all of them) can be cleared.
const FINISHED_SHOWN = 5;
let finishedAll = false;

/** The "Clear history" buttons waiting for their second click, by list: { timer, show }. */
const asking = {};

/** Empties a list of finished games, on a second click: there is no undo. The question survives a refresh of the list. */
function clearButton(list, clear, reload) {
  const button = btn({ label: 'Clear history', icon: 'trash-2', kind: 'quiet', small: true });
  const show = (armed) => {
    button.classList.toggle('armed', armed);
    button.lastChild.textContent = armed ? 'Click again to clear the history' : 'Clear history';
  };
  if (asking[list]) {
    asking[list].show = show;
    show(true);
  }
  button.addEventListener('click', async () => {
    if (!asking[list]) {
      const timer = setTimeout(() => {
        asking[list].show(false);
        delete asking[list];
      }, 4000);
      asking[list] = { timer, show };
      show(true);
      return;
    }
    clearTimeout(asking[list].timer);
    delete asking[list];
    button.disabled = true;
    try {
      await clear();
      toast('History cleared', 'ok');
    } catch (e) {
      toast(errText(e), 'error', 6000);
    }
    reload();
  });
  return button;
}

function finishedGroup(items, reload) {
  const shown = finishedAll ? items : items.slice(0, FINISHED_SHOWN);
  return h(
    'div',
    { class: 'duel-group' },
    h('div', { class: 'duel-group-head' }, h('h3', { class: 'duel-group-title' }, 'Finished'), clearButton('games', () => api.hideFinishedMatches(), reload)),
    h('ul', { class: 'duel-list' }, shown.map((m) => matchRow(m, reload))),
    items.length > FINISHED_SHOWN
      ? btn({
          label: finishedAll ? 'Show fewer' : `Show ${items.length - FINISHED_SHOWN} more`,
          icon: finishedAll ? null : 'chevron-down',
          kind: 'quiet',
          small: true,
          onclick: () => {
            finishedAll = !finishedAll;
            reload();
          },
        })
      : null,
  );
}

/** Finished tower duels, apart: they leave the list by themselves after 30 days. */
let towersAll = false;
function finishedTowers({ finished: rows, clear }, reload) {
  return h(
    'div',
    { class: 'duel-group' },
    h('div', { class: 'duel-group-head' }, h('h3', { class: 'duel-group-title' }, 'Finished tower duels'), clearButton('towers', clear, reload)),
    h('ul', { class: 'duel-list' }, towersAll ? rows : rows.slice(0, 3)),
    rows.length > 3
      ? btn({ label: towersAll ? 'Show fewer' : `Show ${rows.length - 3} more`, icon: towersAll ? null : 'chevron-down', kind: 'quiet', small: true, onclick: () => {
          towersAll = !towersAll;
          reload();
        } })
      : null,
  );
}

async function clearMatch(m, reload) {
  try {
    await api.hideMatch(m.id);
  } catch (e) {
    toast(errText(e), 'error', 6000);
  }
  reload();
}

const OUTCOME = { won: ['You won', 'won'], lost: ['You lost', 'lost'], draw: ['Draw', 'draw'], declined: ['Declined', 'off'], cancelled: ['Cancelled', 'off'], expired: ['Expired', 'off'] };

function matchRow(m, reload) {
  const info = GAME_INFO[m.game];
  let side = null;
  let line;
  if (m.phase === 'your_turn') {
    line = h('span', {}, m.b_moved || m.me === 0 ? 'Your turn' : 'challenged you');
    side = h('span', { class: 'duel-when' }, endsIn({ created_at: m.updated_at }));
  } else if (m.phase === 'waiting') {
    line = h('span', {}, 'Their turn');
    side = h('span', { class: 'duel-when' }, endsIn({ created_at: m.updated_at }));
  } else {
    const [text, kind] = OUTCOME[m.outcome] ?? ['Finished', 'off'];
    line = h('span', {}, '');
    side = h('span', { class: `duel-verdict ${kind}` }, text);
  }
  return h(
    'li',
    { class: `duel match duel-${m.phase === 'over' ? 'done' : m.phase}`, id: `match-invite-${m.id}`, tabindex: -1 },
    avatar({ icon: m.other.avatar_icon, color: m.other.avatar_color, userId: m.other.id }),
    h(
      'div',
      { class: 'duel-main' },
      h('div', { class: 'duel-who' }, h('strong', { translate: 'no' }, m.other.display_name), ' ', line),
      h('div', { class: 'match-game' }, icon(info.icon), h('span', {}, info.name), m.state?.clock ? h('span', { class: 'match-live' }, icon('timer'), h('span', {}, 'Live')) : null),
    ),
    side,
    h(
      'div',
      { class: 'person-actions' },
      btn({ label: m.phase === 'your_turn' ? 'Play' : 'Open', icon: m.phase === 'your_turn' ? 'play' : 'eye', kind: m.phase === 'your_turn' ? 'primary' : '', small: true, onclick: () => playOnline(m, reload) }),
      m.phase === 'over' ? btn({ label: 'Remove this game from your list', icon: 'trash-2', kind: 'quiet', small: true, square: true, onclick: () => clearMatch(m, reload) }) : null,
    ),
  );
}

// ---------------------------------------------------------------- the daily quiz

async function renderQuiz(box, ctx) {
  let q;
  try {
    q = await api.quiz();
  } catch (e) {
    fill(box, h('p', { class: 'hint' }, errText(e)));
    return;
  }
  const again = () => renderQuiz(box, ctx);
  fill(box, q.result ? h('div', { class: 'today games-today' }, quizCard(q, () => openQuiz(q, again))) : quizBanner(q, () => openQuiz(q, again)));
}

// ---------------------------------------------------------------- duels

async function renderDuels(box, ctx) {
  const head = (...aside) => h('div', { class: 'duels-head' }, h('div', {}, h('h2', {}, 'Quiz duels'), h('p', { class: 'hint' }, 'Same 5 questions for both of you. Each plays when they like; the best score wins.')), ...aside);
  const status = await api.accountStatus().catch(() => ({ signed_in: false }));
  if (!status.signed_in) {
    fill(
      box,
      head(),
      h(
        'div',
        { class: 'strip' },
        icon('swords'),
        h('div', { class: 'strip-text' }, h('strong', {}, 'Sign in to challenge your friends'), h('span', {}, 'Optional: your profile lives in Settings.')),
        btn({ label: 'Go to profile', icon: 'log-in', small: true, onclick: () => ctx.goto('settings', { focus: 'profile' }) }),
      ),
    );
    return;
  }
  fill(box, head(), h('div', { class: 'ghost', style: 'height:160px' }));
  const list = await refreshDuelDot();
  if (!list) {
    fill(box, head(), emptyState({ icon: 'triangle-alert', title: 'Could not load your duels', text: 'Check your connection, then try again.', actions: [btn({ label: 'Try again', onclick: () => renderDuels(box, ctx) })] }));
    return;
  }
  const reload = () => renderDuels(box, ctx);
  const challenge = btn({ label: 'Challenge a friend', icon: 'swords', kind: 'primary', onclick: () => pickFriend(ctx, 'Quiz duel', (f) => startDuel(f.user_id, f.display_name, reload)) });
  const groups = [
    ['Your turn', list.filter((d) => d.state === 'your_turn')],
    ['Waiting for them', list.filter((d) => d.state === 'waiting')],
    ['Finished', list.filter((d) => !['your_turn', 'waiting'].includes(d.state))],
  ].filter(([, items]) => items.length);
  fill(
    box,
    head(challenge),
    groups.length
      ? groups.map(([title, items]) => h('div', { class: 'duel-group' }, h('h3', { class: 'duel-group-title' }, title), h('ul', { class: 'duel-list' }, items.map((d) => duelRow(d, ctx, reload)))))
      : h(
          'div',
          { class: 'duels-empty' },
          icon('swords'),
          h('strong', {}, 'No duels yet'),
          h('span', {}, 'Challenge a friend: you play now, they play when they like.'),
        ),
  );
}

/** "Ends in 3 days" for a duel still going (7 days after it started). */
function endsIn(d) {
  const left = Math.ceil((Date.parse(d.created_at) + 7 * DAY - Date.now()) / DAY);
  return left <= 1 ? 'Ends today' : `Ends in ${left} days`;
}

function verdict(d) {
  if (d.state === 'declined') return [d.challenger ? 'They said no' : 'You said no', 'off'];
  if (d.state === 'cancelled') return ['Cancelled', 'off'];
  if (d.state === 'expired') return ['Expired', 'off'];
  if (d.my_score > d.their_score) return ['You won', 'won'];
  if (d.my_score < d.their_score) return ['You lost', 'lost'];
  return ['Draw', 'draw'];
}

function duelRow(d, ctx, reload) {
  const who = h('strong', { translate: 'no' }, d.other.display_name);
  let line;
  let side = null;
  const actions = [];
  if (d.state === 'your_turn') {
    line = d.challenger
      ? h('span', {}, 'Your turn to play')
      : d.their_score == null
        ? h('span', {}, 'challenged you')
        : h('span', {}, h('span', {}, 'scored'), ' ', h('span', { class: 'figures' }, `${d.their_score}/5`), ' · ', h('span', {}, 'beat it!'));
    side = h('span', { class: 'duel-when' }, endsIn(d));
    actions.push(btn({ label: 'Play', icon: 'play', kind: 'primary', small: true, onclick: () => playDuel(d, reload) }));
    if (!d.challenger && d.their_score == null) actions.push(dropBtn(d, 'Decline', reload));
  } else if (d.state === 'waiting') {
    line = h('span', {}, h('span', {}, 'hasn’t played yet'), ' · ', h('span', {}, 'you scored'), ' ', h('span', { class: 'figures' }, `${d.my_score}/5`));
    side = h('span', { class: 'duel-when' }, endsIn(d));
    if (d.challenger) actions.push(dropBtn(d, 'Cancel', reload));
  } else {
    const [text, kind] = verdict(d);
    line =
      d.state === 'done'
        ? h('span', {}, '· ', h('span', {}, 'you'), ' ', h('span', { class: 'figures' }, `${d.my_score} – ${d.their_score}`))
        : h('span', {}, d.my_score != null ? `${d.my_score}/5` : '');
    side = h('span', { class: `duel-verdict ${kind}` }, text);
    actions.push(btn({ label: 'Rematch', icon: 'refresh-cw', small: true, onclick: () => startDuel(d.other.id, d.other.display_name, reload) }));
  }
  return h(
    'li',
    { class: `duel duel-${d.state}`, id: `duel-invite-${d.id}`, tabindex: -1 },
    avatar({ icon: d.other.avatar_icon, color: d.other.avatar_color, userId: d.other.id }),
    h('div', { class: 'duel-main' }, h('div', { class: 'duel-who' }, who, ' ', line)),
    side,
    h('div', { class: 'person-actions' }, actions),
  );
}

function dropBtn(d, label, reload) {
  return btn({
    label,
    kind: 'quiet',
    small: true,
    onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        await api.dropDuel(d.id);
        reload();
      } catch (err) {
        toast(errText(err), 'error');
        e.currentTarget.disabled = false;
      }
    },
  });
}

/** Challenges a friend and, since you're here, lets you play your side right away. */
export async function startDuel(friendId, name, reload = () => {}) {
  let id;
  try {
    id = await api.createDuel(friendId);
  } catch (e) {
    toast(errText(e), 'error', 5000);
    return;
  }
  const list = await refreshDuelDot();
  const d = list?.find((x) => x.id === id);
  reload();
  if (d) playDuel(d, reload);
  else toast(`Duel sent to ${name}`, 'ok');
}

async function playDuel(d, reload) {
  let questions;
  try {
    questions = await api.duelQuestions(d.id, d.questions);
  } catch (e) {
    toast(errText(e), 'error', 6000);
    return;
  }
  openQuiz({ questions }, () => {}, { duel: { id: d.id, ids: d.questions, other: d.other.display_name, theirScore: d.their_score, onClose: reload } });
}

/** The list of friends to challenge; `onPick(friend)` once one is chosen. `taken(friend)`: why not this one, or null. */
async function pickFriend(ctx, title, onPick, extra = null, taken = () => null) {
  let data;
  try {
    data = await api.socialOverview();
  } catch (e) {
    toast(errText(e), 'error');
    return;
  }
  const friends = data.friends.filter((f) => f.state === 'friend');
  const previousFocus = document.activeElement;
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    previousFocus?.focus?.();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const body = friends.length
    ? h(
        'ul',
        { class: 'duel-list pick-list' },
        friends.map((f) =>
          h(
            'li',
            { class: 'duel' },
            avatar({ icon: f.avatar_icon, color: f.avatar_color, userId: f.user_id }),
            h('div', { class: 'duel-main' }, h('strong', { translate: 'no' }, f.display_name)),
            taken(f) ? h('span', { class: 'duel-when' }, taken(f)) : h('div', { class: 'person-actions' }, btn({ label: 'Challenge', icon: 'swords', kind: 'primary', small: true, onclick: () => { close(); onPick(f); } })),
          ),
        ),
      )
    : emptyState({
        icon: 'users',
        title: 'No friends to challenge yet',
        text: 'Find people on freetime in Friends → Meet, or send your invite link.',
        actions: [btn({ label: 'Meet people', icon: 'user-plus', kind: 'primary', onclick: () => { close(); ctx.goto('friends', { tab: 'meet' }); } })],
      });
  const card = h(
    'section',
    { class: 'quiz pick-friend', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Challenge a friend' },
    h('div', { class: 'coupon-head' }, h('span', {}, h('span', {}, 'Challenge a friend'), ' · ', h('span', {}, title)), h('button', { type: 'button', class: 'quiz-close', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h('div', { class: 'quiz-body' }, extra, body),
  );
  const backdrop = h('div', { class: 'quiz-backdrop', onclick: (e) => e.target === backdrop && close() }, card);
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey);
  card.querySelector('button.btn, .quiz-close')?.focus();
}
