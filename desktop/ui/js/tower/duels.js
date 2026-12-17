// Ticket Tower duels: you play a round, a friend gets exactly the same one, each when they like. The server picks the
// seed, keeps both rounds and computes the scores; this file asks, lists and shows. The game itself is in screen.js.
//
// Nothing here shows up when duels can't be used: signed out, offline, or a server that doesn't have them yet.

import { api } from '../api.js';
import { avatar } from '../avatars.js';
import { btn, errText, fill, h, icon, toast } from '../dom.js';
import { gameWindow } from '../game-window.js';
import { ideaLine, soundToggle } from '../play/screen.js';
import { sound } from '../play/sound.js';
import { RULES_VERSION } from './logic.js';
import { openTower, twoTowers } from './screen.js';

const points = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;
const nameOf = (friend) => h('span', { translate: 'no' }, friend.name);
/** A friend as this file keeps them, from the lists of the app. */
export const friendOf = (f) => ({ id: f.user_id ?? f.id, name: f.display_name, icon: f.avatar_icon, color: f.avatar_color });

// ---------------------------------------------------------------- rounds that still have to reach the server

// A round is kept here from the moment it counts until the server has it, so a closed window or a lost connection
// loses nothing. Either a challenge (one at most: the server only takes the latest round) or answers, one per duel:
//   { key: 'challenge', friend, seed, rules, presses, score, at }
//   { key: <duel id>, friend, seed, ghost, toBeat, presses, tick, until, ended, score, at }
const KEPT = 'freetime.tower.unsent';
const DAY = 86400000;

function kept() {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r?.key && r.friend?.id && Array.isArray(r.presses) && Date.now() - r.at < DAY) : [];
  } catch {
    return [];
  }
}

function setKept(list) {
  try {
    localStorage.setItem(KEPT, JSON.stringify(list));
  } catch {
    // Private mode or full storage: the round can still be sent from the open window.
  }
}

const keptRound = (key) => kept().find((r) => r.key === key) ?? null;
const keep = (round) => setKept([...kept().filter((r) => r.key !== round.key), round]);
const forget = (key) => setKept(kept().filter((r) => r.key !== key));

/** Server answers that no second try can change. Anything else (no network, a busy server) is worth another try. */
const FINAL = /latest duel round|too old to send|other rules|can’t be replayed|already played|duel is over|no such duel|only (challenge|play with) your friends/i;

/** Why it failed, for the player. A cut connection is said in words, not in the browser's or the server's own terms. */
const CUT = /^(network error|unreadable response|unexpected response)|failed to fetch|networkerror|load failed/i;
const reason = (e) => (CUT.test(errText(e)) ? 'The server can’t be reached. Check your connection and try again.' : errText(e));

// ---------------------------------------------------------------- finished duels you cleared from the list

// Only their ids, on this device: the server drops them from the list after 30 days anyway, and the record stays.
const HIDDEN = 'freetime.tower.hidden';

function hidden() {
  try {
    const ids = JSON.parse(localStorage.getItem(HIDDEN) ?? '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

/** Clears finished duels from the list. `duels` is the whole list: ids that left it are forgotten. */
function hide(ids, duels) {
  const now = hidden();
  for (const id of ids) now.add(id);
  try {
    localStorage.setItem(HIDDEN, JSON.stringify(duels.map((d) => d.id).filter((id) => now.has(id))));
  } catch {
    toast('Couldn’t save that on this device', 'error', 5000);
  }
}

// ---------------------------------------------------------------- what the server knows

let available = false;

/** True if the last look found duels on the server. */
export const towerDuelsAvailable = () => available;

/** Your duels, or null when they can't be used: then every screen does as if they didn't exist. */
export async function loadTowerDuels() {
  try {
    const { signed_in: signedIn } = await api.accountStatus();
    if (!signedIn) {
      available = false;
      setKept([]); // they belong to the account that left
      return null;
    }
    const { supported, duels } = await api.towerDuels();
    available = supported === true;
    return available ? duels : null;
  } catch {
    available = false;
    return null;
  }
}

const sending = new Set(); // keys of the rounds on their way
const changed = () => document.dispatchEvent(new CustomEvent('tower-duels-changed'));

/**
 * Sends a kept round. Returns the server's answer, or throws; the round is forgotten once it arrived, or once it can
 * never be accepted. After a cut connection the first try may have arrived without us knowing: the list tells.
 */
async function deliver(round) {
  const challenge = round.key === 'challenge';
  sending.add(round.key);
  try {
    const answer = challenge
      ? await api.createTowerDuel(round.friend.id, round.presses, round.seed, round.rules)
      : await api.playTowerDuel(round.key, round.presses);
    forget(round.key);
    return answer;
  } catch (e) {
    const message = reason(e);
    if (/latest duel round|already played/i.test(message)) {
      const there = (await loadTowerDuels())?.find((d) => (challenge
        ? d.challenger && d.other.id === round.friend.id && d.my_score === round.score && Date.parse(d.created_at) > round.at - 60000
        : d.id === round.key && d.state === 'done'));
      if (there) {
        forget(round.key);
        return challenge ? { id: there.id, score: there.my_score } : { score: there.my_score, their_score: there.their_score };
      }
    }
    const final = FINAL.test(message);
    if (final) forget(round.key);
    throw Object.assign(new Error(message), { final });
  } finally {
    sending.delete(round.key);
    changed();
  }
}

// ---------------------------------------------------------------- you challenge a friend

let starting = false;

/** A new duel round against `friend`: the server gives the seed, you play it, then you send it. */
export async function challengeToTower(friend) {
  const waiting = keptRound('challenge');
  if (waiting) return unsentFirst(waiting, friend);
  return startRound(friend);
}

async function startRound(friend) {
  if (starting) return;
  starting = true;
  let round;
  try {
    // What the server would refuse after the round is better known before playing it.
    const open = ((await loadTowerDuels()) ?? []).filter((d) => ['your_turn', 'waiting'].includes(d.state));
    if (open.some((d) => d.other.id === friend.id)) throw new Error('you already have a tower duel going with this friend');
    if (open.filter((d) => d.challenger).length >= 5) throw new Error('you have 5 tower duels waiting already: let your friends play first');
    round = await api.startTowerRound(RULES_VERSION);
  } catch (e) {
    toast(reason(e), 'error', 6000);
    return;
  } finally {
    starting = false;
  }
  forget('challenge'); // the server only takes the latest round
  const startedAt = Date.now();
  openTower({
    seed: round.seed,
    onClose: () => {
      if (keptRound('challenge') && !sending.has('challenge')) toast('Your round is kept: send it from the Games page within 15 minutes.', 'info', 5000);
      changed();
    },
    duel: {
      name: friend.name,
      intro: h('p', { class: 'tower-how strong' }, 'You play first. Then', ' ', nameOf(friend), ' ', h('span', {}, 'gets exactly the same tickets.')),
      onEnd: (run) => {
        const mine = { key: 'challenge', friend, seed: run.seed, rules: run.rules, presses: run.presses, score: run.score, at: startedAt };
        keep(mine);
        return (panel) => showToSend(panel, mine, run);
      },
    },
  });
}

function showToSend(panel, round, run, error = null) {
  const { friend } = round;
  const send = btn({ label: error ? 'Send again' : `Send to ${friend.name}`, icon: 'send', kind: 'primary', onclick: async () => {
    send.disabled = true;
    again.disabled = true;
    panel.say('Sending your round…');
    try {
      await deliver(round);
      if (panel.isOpen()) showSent(panel, round);
      else toast('Duel sent', 'ok');
    } catch (e) {
      if (!panel.isOpen()) toast(e.message, 'error', 6000);
      else if (e.final) showRefused(panel, friend, e.message);
      else showToSend(panel, round, run, e.message);
    }
  } });
  const again = btn({ label: 'Play another round', icon: 'refresh-cw', kind: 'quiet', onclick: () => {
    forget('challenge');
    panel.close();
    startRound(friend);
  } });
  if (error) panel.say('Not sent yet');
  panel.show([
    h('h3', { class: 'tower-verdict' }, error ? 'Not sent yet' : run.ended === 'time' ? 'A whole minute!' : run.height >= 10 ? 'Nice tower' : 'Round over'),
    total(run.score),
    error ? trouble(error) : h('p', { class: 'tower-detail' }, h('span', {}, `${run.height} ${run.height === 1 ? 'ticket' : 'tickets'}`), ' · ', h('span', {}, `${run.perfects} perfect`)),
    h('div', { class: 'tower-actions' }, send, again),
    h('p', { class: 'tower-hint' }, 'You have 15 minutes to send this round.'),
  ]);
}

const total = (score) => h('p', { class: 'tower-total' }, h('strong', { translate: 'no' }, String(score)), ' ', h('span', {}, score === 1 ? 'point' : 'points'));
/** An error in plain words, in the window rather than in a message that goes away. */
const trouble = (text) => h('p', { class: 'tower-trouble', role: 'alert' }, icon('triangle-alert'), h('span', {}, text));

function showSent(panel, { friend, score }) {
  sound('win');
  panel.say('Duel sent');
  panel.show([
    h('h3', { class: 'tower-verdict' }, h('span', {}, 'Sent to'), ' ', nameOf(friend)),
    total(score),
    h('p', { class: 'tower-detail' }, 'They have 7 days to open it. Both towers will be here once they’ve played.'),
    h('div', { class: 'tower-actions' }, btn({ label: 'Done', icon: 'check', kind: 'primary', onclick: panel.close })),
    ideaLine('tower', panel.close),
  ]);
}

function showRefused(panel, friend, message) {
  panel.say('This round can’t be sent');
  panel.show([
    h('h3', { class: 'tower-verdict' }, 'This round can’t be sent'),
    trouble(message),
    h('div', { class: 'tower-actions' }, btn({ label: 'Challenge again', icon: 'refresh-cw', kind: 'primary', onclick: () => {
      panel.close();
      startRound(friend);
    } })),
    ideaLine('tower', panel.close),
  ]);
}

/** A new round makes the last one impossible to send: that has to be a choice. */
function unsentFirst(round, friend) {
  const ui = note(round.friend.name);
  const send = btn({ label: 'Send it', icon: 'send', kind: 'primary', onclick: async () => {
    ui.close();
    await sendKept(round);
  } });
  fill(ui.area, h('div', { class: 'tower-note' },
    h('p', {}, h('span', {}, 'Your last round isn’t sent yet:'), ' ', h('strong', {}, points(round.score)), '.'),
    h('p', {}, 'A new round replaces it.'),
    h('div', { class: 'tower-actions' }, send, btn({ label: 'Play a new round', kind: 'quiet', onclick: () => {
      ui.close();
      startRound(friend);
    } }))));
  send.focus();
}

/** Sends a kept round from the list, without its window. */
async function sendKept(round) {
  try {
    const answer = await deliver(round);
    if (round.key === 'challenge') toast('Duel sent', 'ok');
    else openResult({ duelId: round.key, friend: round.friend, seed: round.seed, mine: { presses: round.presses, score: answer.score }, theirs: { presses: round.ghost, score: answer.their_score } });
  } catch (e) {
    toast(e.message, 'error', 6000);
  }
}

const note = (name) => gameWindow({ name: 'Ticket Tower', iconName: 'ticket', head: [h('span', {}, 'vs'), ' ', h('span', { translate: 'no' }, name)], className: 'tower-note-window' });

// ---------------------------------------------------------------- you answer a duel

/** Before anything starts: one try, and the clock. Only the button here opens the duel. */
function explain(duel) {
  const friend = friendOf(duel.other);
  const ui = note(friend.name);
  const go = btn({ label: 'Open and play', icon: 'play', kind: 'primary', onclick: async () => {
    go.disabled = true;
    fill(ui.status, h('span', {}, 'Opening the duel…'));
    try {
      const round = await openDuel(duel);
      if (!ui.isOpen()) return toast('The duel is open: you have 10 minutes to play it, from the Games page.', 'info', 6000);
      ui.close();
      answer(round);
    } catch (e) {
      fill(ui.status);
      fill(problem, trouble(reason(e)));
      go.disabled = false;
      changed();
    }
  } });
  const problem = h('div', {});
  fill(ui.area, h('div', { class: 'tower-note' },
    h('p', {}, nameOf(friend), ' ', h('span', {}, 'played first. You get exactly the same tickets.')),
    h('ul', { class: 'tower-terms' },
      h('li', {}, icon('ticket'), h('span', {}, 'You have one try.')),
      h('li', {}, icon('timer'), h('span', {}, 'Once you open it, you have 10 minutes to play.')),
      h('li', {}, icon('calendar'), h('span', {}, 'Not now? It waits for you.'), ' ', h('span', {}, endsIn(duel)))),
    problem,
    h('div', { class: 'tower-actions' }, go, btn({ label: 'Not now', kind: 'quiet', onclick: ui.close }))));
  go.focus();
}

/** Opens the duel on the server (this starts the 10 minutes), or finds back the round already going. */
async function openDuel(duel) {
  const going = keptRound(duel.id);
  const c = await api.openTowerDuel(duel.id, RULES_VERSION);
  const round = {
    key: duel.id, friend: friendOf(duel.other), seed: c.seed, ghost: c.ghost, toBeat: c.score_to_beat,
    presses: going?.presses ?? [], tick: going?.tick ?? 0, until: going?.until ?? (duel.opened ? Date.parse(c.play_before) : Date.now() + 600000), ended: false, score: 0, at: Date.now(),
  };
  keep(round);
  changed();
  return round;
}

function answer(round) {
  const { friend } = round;
  let closed = false;
  openTower({
    seed: round.seed,
    onClose: () => {
      closed = true;
      if (!round.ended && round.tick) toast('Your round is paused: go on from the Games page before the 10 minutes are over.', 'info', 5000);
      changed();
    },
    duel: {
      name: friend.name,
      toBeat: round.toBeat,
      ghost: round.ghost,
      resume: round.tick > 0 ? { presses: round.presses, tick: round.tick } : null,
      intro: round.tick > 0
        ? h('p', { class: 'tower-how strong' }, 'Your round goes on from where you left it.')
        : h('p', { class: 'tower-how strong' }, h('span', {}, 'One try. The small pale tower at the side is'), ' ', nameOf(friend), '.'),
      // One try: a closed window pauses the round, it never gives a second one.
      onProgress: (presses, tick) => keep(Object.assign(round, { presses, tick })),
      onEnd: (run) => {
        keep(Object.assign(round, { presses: run.presses, ended: true, score: run.score }));
        const arrival = deliver(round);
        // The window may be closed before the answer: say what became of the round all the same.
        arrival.then(
          () => closed && toast('Your round was sent. See both towers on the Games page.', 'ok', 5000),
          (e) => closed && toast(e.final ? e.message : 'Your round isn’t sent yet: try again from the Games page.', 'error', 6000),
        );
        return (panel) => showSending(panel, round, arrival);
      },
    },
  });
}

async function showSending(panel, round, arrival) {
  panel.show([total(round.score), h('p', { class: 'tower-detail' }, 'Sending your round…')]);
  try {
    const result = await arrival;
    if (!panel.isOpen()) return;
    await showResult(panel, {
      duelId: round.key, friend: round.friend, seed: round.seed,
      mine: { presses: round.presses, score: result.score }, theirs: { presses: round.ghost, score: result.their_score },
    });
  } catch (e) {
    if (!panel.isOpen()) return;
    panel.say('Not sent yet');
    const retry = btn({ label: 'Send again', icon: 'send', kind: 'primary', onclick: () => {
      panel.say('Sending your round…');
      showSending(panel, round, deliver(round));
    } });
    panel.show([
      h('h3', { class: 'tower-verdict' }, e.final ? 'This round can’t be sent' : 'Not sent yet'),
      total(round.score),
      trouble(e.message),
      e.final ? ideaLine('tower', panel.close) : [
        h('div', { class: 'tower-actions' }, retry),
        h('p', { class: 'tower-hint' }, 'Your round is kept. You can also send it later from the Games page, while the duel is open.'),
      ],
    ]);
  }
}

// ---------------------------------------------------------------- the end of a duel

/** `mine` and `theirs`: { presses, score }. `panel` is the window of the round, or of a duel opened again. */
async function showResult(panel, { duelId, friend, seed, mine, theirs, record = undefined }) {
  const gap = mine.score - theirs.score;
  const verdict = gap > 0 ? h('span', {}, 'You won!') : gap === 0 ? h('span', {}, 'It’s a tie!') : [nameOf(friend), ' ', h('span', {}, 'takes this one')];
  const words = gap === 0 ? 'Exactly the same score. That’s rare.' : gap > 0 ? 'Well played.' : gap >= -5 ? 'So close. Well played.' : 'A good round all the same.';
  const history = h('p', { class: 'tower-record', hidden: true });
  const showRecord = (r) => {
    if (!r || r.wins + r.draws + r.losses === 0) return;
    history.hidden = false;
    fill(history, icon('swords'), h('span', {}, h('span', {}, 'Against'), ' ', nameOf(friend)), h('strong', {}, `${r.wins} won · ${r.draws} drawn · ${r.losses} lost`));
  };
  panel.say(gap > 0 ? 'You won!' : gap === 0 ? 'It’s a tie!' : [nameOf(friend), ' ', h('span', {}, 'takes this one')]);
  panel.show([
    h('h3', { class: 'tower-verdict' }, verdict),
    h('p', { class: 'tower-total versus', translate: 'no' }, h('strong', { class: 'p1' }, String(mine.score)), ' – ', h('strong', { class: 'p0' }, String(theirs.score))),
    h('p', { class: 'tower-detail' }, words),
    history,
    h('div', { class: 'tower-actions' }, btn({ label: 'Rematch', icon: 'refresh-cw', kind: 'primary', onclick: () => {
      panel.close();
      challengeToTower(friend);
    } })),
    ideaLine('tower', panel.close),
  ], twoTowers(seed, mine, theirs, friend.name));
  if (record === undefined) {
    if (gap >= 0) sound(gap ? 'win' : 'draw');
    showRecord((await loadTowerDuels())?.find((d) => d.id === duelId)?.record);
  } else showRecord(record);
}

/** A window straight on the result: a finished duel from the list, or a round sent from there. */
function openResult(result) {
  let towers = null;
  const ui = gameWindow({
    name: 'Ticket Tower', iconName: 'ticket', className: 'tower-window', actions: [soundToggle()],
    head: [h('span', {}, 'vs'), ' ', h('span', { translate: 'no' }, result.friend.name)],
    onClose: () => towers?.destroy(),
  });
  const field = h('div', { class: 'tower-field' });
  const side = h('div', { class: 'tower-result' });
  ui.area.append(h('div', { class: 'tower over' }, field, side));
  const panel = {
    isOpen: ui.isOpen,
    close: ui.close,
    say: (text) => fill(ui.status, h('span', {}, text)),
    show(nodes, both) {
      towers = both;
      fill(field, both.el);
      fill(side, nodes);
      both.el.addEventListener('pointerdown', both.skip);
      both.play();
      side.querySelector('.btn.primary')?.focus({ preventScroll: true });
    },
  };
  return showResult(panel, result);
}

async function seeTowers(duel, button) {
  button.disabled = true;
  try {
    const runs = await api.towerDuelRuns(duel.id);
    if (!runs) toast('These towers can’t be shown any more.', 'info');
    else if (runs.rules !== RULES_VERSION) toast('These towers were built with other rules.', 'info');
    else await openResult({ duelId: duel.id, friend: friendOf(duel.other), seed: runs.seed, mine: runs.mine, theirs: runs.theirs, record: duel.record });
  } catch (e) {
    toast(reason(e), 'error', 6000);
  }
  button.disabled = false;
}

// ---------------------------------------------------------------- the list, among the other games with friends

/** "Ends in 3 days" until it's opened, then the minutes left. */
function endsIn(duel) {
  const left = (keptRound(duel.id)?.until ?? Date.parse(duel.play_before)) - Date.now();
  if (duel.opened) {
    const minutes = Math.max(1, Math.min(10, Math.ceil(left / 60000)));
    return `${minutes} min left`;
  }
  const days = Math.ceil(left / DAY);
  return days <= 1 ? 'Ends today' : `Ends in ${days} days`;
}

/** How many duels wait for you. */
export const towerTurns = (duels) => (duels ?? []).filter((d) => d.state === 'your_turn').length;

/**
 * The rows of your duels, for the groups of the Games page: { turn, waiting, finished }, and `clear` for the finished
 * ones. Showing them opens nothing: the 10 minutes only start with the button of `explain`.
 */
export function towerRows(duels, reload) {
  const turn = kept().filter((r) => r.key === 'challenge' || (r.ended && duels?.find((d) => d.id === r.key)?.state !== 'done')).map((r) => unsentRow(r, reload));
  const waiting = [];
  const finished = [];
  const over = [];
  const cleared = hidden();
  for (const d of duels ?? []) {
    if (keptRound(d.id)?.ended && d.state !== 'done') continue; // already there, as a round to send
    if (d.state === 'your_turn' || d.state === 'waiting') {
      (d.state === 'your_turn' ? turn : waiting).push(duelRow(d, reload));
    } else if (!cleared.has(d.id)) {
      over.push(d.id);
      finished.push(duelRow(d, reload, () => hide([d.id], duels)));
    }
  }
  return { turn, waiting, finished, clear: () => hide(over, duels ?? []) };
}

function row({ id = null, state, who, line, detail, side = null, actions }) {
  return h(
    'li',
    { class: `duel match duel-${state}`, id, tabindex: id ? -1 : null },
    avatar({ icon: who.icon, color: who.color, userId: who.id }),
    h(
      'div',
      { class: 'duel-main' },
      h('div', { class: 'duel-who' }, h('strong', { translate: 'no' }, who.name), ' ', line),
      h('div', { class: 'match-game' }, icon('ticket'), h('span', {}, 'Ticket Tower')),
      detail ? h('div', { class: 'tower-row-detail' }, detail) : null,
    ),
    side,
    h('div', { class: 'person-actions' }, actions),
  );
}

function unsentRow(round, reload) {
  const send = btn({ label: 'Send again', icon: 'send', kind: 'primary', small: true, onclick: async () => {
    send.disabled = true;
    await sendKept(round);
    reload();
  } });
  return row({
    state: 'your_turn',
    who: round.friend,
    line: h('span', {}, 'Not sent yet'),
    detail: h('span', {}, h('span', {}, 'You scored'), ' ', h('span', { class: 'figures' }, String(round.score))),
    // Only a challenge can be thrown away: an answer is your one try.
    actions: [send, round.key === 'challenge' ? btn({ label: 'Throw away', kind: 'quiet', small: true, onclick: () => {
      forget(round.key);
      reload();
    } }) : null],
  });
}

const VERDICT = { declined: (d) => (d.challenger ? 'They said no' : 'You said no'), cancelled: () => 'Cancelled', expired: () => 'Expired' };

function duelRow(d, reload, clear = null) {
  const base = { id: `tower-invite-${d.id}`, state: d.state, who: friendOf(d.other) };
  const when = h('span', { class: 'duel-when' }, d.play_before ? endsIn(d) : null);
  if (d.state === 'your_turn') {
    const open = btn({ label: d.opened ? 'Continue' : 'Play', icon: 'play', kind: 'primary', small: true, onclick: async () => {
      if (!d.opened) return explain(d);
      open.disabled = true;
      try {
        answer(await openDuel(d));
      } catch (e) {
        toast(reason(e), 'error', 6000);
        reload();
      }
      open.disabled = false;
    } });
    return row({
      ...base, side: when,
      line: h('span', {}, d.opened ? 'Your round is open' : 'challenged you'),
      detail: d.opened ? null : h('span', {}, 'One try, and 10 minutes once you open it'),
      actions: [open, d.opened ? null : dropButton(d, 'Decline', reload)],
    });
  }
  if (d.state === 'waiting') {
    return row({
      ...base, side: when,
      line: h('span', {}, d.opened ? 'is playing' : 'hasn’t played yet'),
      detail: h('span', {}, h('span', {}, 'You scored'), ' ', h('span', { class: 'figures' }, String(d.my_score))),
      actions: d.opened ? [] : [dropButton(d, 'Take back', reload)],
    });
  }
  const done = d.state === 'done';
  const [text, kind] = !done ? [VERDICT[d.state]?.(d) ?? 'Finished', 'off']
    : d.my_score > d.their_score ? ['You won', 'won'] : d.my_score < d.their_score ? ['You lost', 'lost'] : ['Draw', 'draw'];
  const see = btn({ label: 'See the towers', icon: 'eye', small: true, onclick: () => seeTowers(d, see) });
  return row({
    ...base,
    side: h('span', { class: `duel-verdict ${kind}` }, text),
    line: done ? h('span', {}, '· ', h('span', {}, 'you'), ' ', h('span', { class: 'figures' }, `${d.my_score} – ${d.their_score}`)) : '',
    actions: [
      done ? see : null,
      btn({ label: 'Rematch', icon: 'refresh-cw', small: true, onclick: () => challengeToTower(friendOf(d.other)) }),
      btn({ label: 'Remove this duel from your list', icon: 'trash-2', kind: 'quiet', small: true, square: true, onclick: () => { clear(); reload(); } }),
    ],
  });
}

/** Says no to a duel, or takes yours back: only possible until it's opened. */
function dropButton(d, label, reload) {
  const b = btn({ label, kind: 'quiet', small: true, onclick: async () => {
    b.disabled = true;
    try {
      await api.dropTowerDuel(d.id);
    } catch (e) {
      toast(reason(e), 'error', 6000);
    }
    reload();
  } });
  return b;
}
