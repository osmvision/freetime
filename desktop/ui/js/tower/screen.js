// Ticket Tower: the window, the keys, the clock and the end of a round, alone or two players side by side. The
// rules are in logic.js, the drawing in draw.js.
//
// The rules advance in fixed steps of 1/60 second, whatever the screen's refresh rate; between two steps only the
// drawing moves. A press is counted at once, on the step nearest to it, without waiting for the next frame.

import { btn, fill, h, icon } from '../dom.js';
import { gameWindow } from '../game-window.js';
import { ideaLine, soundToggle } from '../play/screen.js';
import { sound } from '../play/sound.js';
import { TowerView } from './draw.js';
import { ROUND_TICKS, RULES_VERSION, STREAK, TICKS_PER_SECOND, newTower, step } from './logic.js';

/** Speed of the optional slower solo game, in percent. It has its own best score and never counts in a duel. */
const SLOW = 60;
const COUNT = 3; // "3, 2, 1" before two players start, and after a pause
const COUNT_STEP = 0.6; // seconds for each
const END_MS = 700; // the last ticket falls before the result shows
const QUIET_MS = 500; // "Play again" waits for the player to stop pressing, so nothing restarts by accident
const LONGEST_FRAME = 0.1; // a slower frame slows the game down instead of jumping ahead

const store = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private mode or full storage: the game still works, the score just isn't kept.
    }
  },
};

const BEST = 'freetime.tower.best'; // { normal: { score, height }, slow: { score, height } }
const PACE = 'freetime.tower.slow';
const KEYS = 'freetime.tower.keys'; // [{ code, label }, { code, label }]

export function bestTower(slow = false) {
  const best = store.get(BEST)?.[slow ? 'slow' : 'normal'];
  return Number.isInteger(best?.score) && Number.isInteger(best?.height) ? best : { score: 0, height: 0 };
}

// S and L: far apart, and at the same place with the same letter on QWERTY, AZERTY and QWERTZ. Keys are kept by
// their place on the keyboard (`code`), so switching layout doesn't move them; `label` is what is printed there.
const DEFAULT_KEYS = [{ code: 'KeyS', label: 'S' }, { code: 'KeyL', label: 'L' }];

function savedKeys() {
  const keys = store.get(KEYS);
  const valid = Array.isArray(keys) && keys.length === 2 && keys.every((k) => typeof k?.code === 'string' && typeof k.label === 'string');
  return valid && keys[0].code !== keys[1].code ? keys.map(({ code, label }) => ({ code, label: label.slice(0, 12) })) : DEFAULT_KEYS.slice();
}

const ARROWS = { ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow' };

/** The label of a key a player may choose, or null: letters, digits, signs, Space, Enter and the arrows. */
function keyLabel(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || !e.code) return null;
  if (e.code === 'Space') return 'Space';
  if (e.key === 'Enter') return 'Enter';
  if (ARROWS[e.key]) return ARROWS[e.key];
  return e.key.length === 1 ? e.key.toUpperCase() : null;
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const tickets = (n) => `${n} ${n === 1 ? 'ticket' : 'tickets'}`;
const points = (n) => `${n} ${n === 1 ? 'point' : 'points'}`;

let last = null;

/**
 * The last solo round finished at the normal speed since the app opened, or null.
 * `{ rules, seed, presses, score, height, perfects, ended, ticks }`, where `seed` and `presses` are exactly what
 * `simulate(seed, presses)` takes: the server replays them and finds the same score. Rounds at the slower speed,
 * with two players, or closed before their end are never given.
 */
export const lastRun = () => last && structuredClone(last);

/**
 * Opens the game. `players`: 1 or 2. `seed` (a whole number from 0 to 4294967295) makes every round of this window
 * the same one: for a friend's duel, and for the tests. Without it, each round is new.
 *
 * `duel` turns a solo round into one side of a duel with a friend (duels.js), always at the normal speed:
 *   { name, intro, toBeat, ghost, resume, onProgress(presses, tick), onEnd(run) }
 * `intro`: what the start card says. `ghost`: the friend's presses, shown small beside the field as they played them,
 * and `toBeat`: their score; both null when you play first. `resume`: `{ presses, tick }` of a round that was closed
 * before its end: it goes on from that very step. `onProgress` hears of every drop, pause and early close, `onEnd` of
 * the end, at once; it returns the function that shows the result, given `{ show, say, isOpen, close }`.
 */
export function openTower({ players = 1, seed = null, onClose = null, duel = null } = {}) {
  const solo = players === 1;
  let keys = savedKeys();
  let slow = solo && !duel && store.get(PACE) === true;
  let phase = 'ready'; // ready, count, play, pause, over
  let seats = [];
  let raf = 0;
  let lastTime = 0; // of the last frame or press
  let due = 0; // steps not played yet, as a fraction
  let counting = 0;
  let pressedAt = 0; // the last press after the end
  let shownSecond = null;
  let shown = null; // both towers of a finished duel
  let ghost = null; // the friend's round, replayed next to yours: { state, presses }
  let choosing = null; // the key being changed: { i, button }
  const timers = new Set();
  const later = (ms, fn) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  const head = h('span', {});
  const ui = gameWindow({
    name: 'Ticket Tower',
    iconName: 'ticket',
    head,
    className: 'tower-window',
    actions: [soundToggle()],
    busy: () => ['play', 'count', 'pause'].includes(phase) || (phase === 'over' && resting()),
    onClose: () => {
      if (['play', 'count', 'pause'].includes(phase)) progress();
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('blur', pause);
      seats.forEach((s) => s.view.destroy());
      shown?.destroy();
      onClose?.();
    },
  });

  const time = h('span', { class: 'tower-time', translate: 'no' });
  const bar = h('i', {});
  const stage = h('div', {
    class: `tower-seats${solo ? '' : ' two'}`,
    tabindex: '0',
    role: 'group',
    'aria-label': solo ? 'The tower. Space or Enter drops the ticket.' : 'The two towers. Each player drops with their own key.',
    onpointerdown: onPointer,
  });
  const cover = h('div', { class: 'tower-cover' });
  const result = h('div', { class: 'tower-result', hidden: true });
  const root = h(
    'div',
    { class: 'tower' },
    h('div', { class: 'tower-field' }, h('div', { class: 'tower-clock' }, h('span', { class: 'tower-bar', 'aria-hidden': 'true' }, bar), time), stage, cover),
    result,
  );
  ui.area.append(root);
  seats = Array.from({ length: players }, (_, i) => seat(i));
  stage.append(...seats.map((s) => s.el));

  document.addEventListener('keydown', onKey, true);
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('blur', pause);
  ready();

  /** One player's half: the canvas, and the score on top of it. */
  function seat(i) {
    const canvas = h('canvas', { class: 'tower-canvas', 'aria-hidden': 'true' });
    const score = h('strong', { class: 'tower-score', translate: 'no' }, '0');
    const pips = h('span', { class: 'tower-pips', 'aria-hidden': 'true' }, Array.from({ length: STREAK }, () => h('i', {})));
    const badge = h('kbd', { class: 'tower-key' });
    const name = `Player ${i + 1}`;
    const el = h(
      'div',
      { class: `tower-seat${solo ? '' : ` p${i}`}`, role: 'group', 'aria-label': solo ? null : name },
      canvas,
      h(
        'div',
        { class: 'tower-hud' },
        solo ? null : h('span', { class: 'tower-who' }, h('span', {}, name), badge),
        h('span', { class: 'tower-points' }, h('span', { class: 'visually-hidden' }, 'Score'), score, pips),
      ),
    );
    if (duel?.toBeat != null) {
      el.querySelector('.tower-hud').append(h('span', { class: 'tower-rival' },
        h('span', { class: 'tower-rival-name', translate: 'no' }, duel.name), h('strong', { translate: 'no' }, String(duel.toBeat)), h('span', {}, 'to beat')));
    }
    const view = new TowerView(canvas);
    view.onStale = wake;
    return { i, el, name, score, pips, badge, view, state: null, presses: [] };
  }

  // ---------------------------------------------------------------- a round

  /** Sets up a new tower for everyone, on the same seed: both players get exactly the same tickets. */
  function deal() {
    const s = seed ?? randomSeed();
    for (const p of seats) {
      p.state = newTower(s, slow ? SLOW : 100);
      p.presses = [];
      p.el.classList.remove('out', 'won');
      p.el.querySelector('.tower-stamp')?.remove();
      p.view.reset(p.state, solo && !duel ? bestTower(slow).height : 0);
    }
    if (duel) dealDuel(s);
    seats.forEach(showScore);
    due = 0;
    shownSecond = null;
    showTime();
    root.classList.remove('over');
    result.hidden = true;
    result.replaceChildren();
  }

  /** The friend's ghost, and the part of the round already played if the window was closed on it. */
  function dealDuel(s) {
    const [p] = seats;
    if (duel.ghost) {
      ghost = { state: newTower(s), presses: new Set(duel.ghost) };
      p.view.ghost = { state: ghost.state, name: duel.name };
    }
    if (!duel.resume) return;
    const done = new Set(duel.resume.presses);
    while (!p.state.ended && p.state.tick < duel.resume.tick) {
      stepGhost();
      const { slide, tick: at } = p.state;
      const from = { x: slide.x, w: slide.w };
      for (const e of step(p.state, done.has(at))) {
        if (e.type !== 'land') continue;
        p.view.landed(e, from);
        p.presses.push(at);
      }
    }
    p.view.still();
  }

  function stepGhost() {
    if (ghost && !ghost.state.ended) step(ghost.state, ghost.presses.has(ghost.state.tick));
  }

  function progress() {
    duel?.onProgress?.([...seats[0].presses], seats[0].state.tick);
  }

  function setPhase(next) {
    phase = next;
    root.dataset.phase = next;
  }

  function ready() {
    timers.forEach(clearTimeout);
    timers.clear();
    setPhase('ready');
    showHead();
    showKeys();
    deal();
    say(solo ? 'One minute, one button' : 'One minute, one key each');
    showStart();
  }

  function showHead() {
    if (duel) return fill(head, h('span', {}, 'vs'), ' ', h('span', { translate: 'no' }, duel.name));
    const best = bestTower(slow).score;
    fill(head, solo ? (best ? [h('span', {}, 'Best'), ' ', h('span', { class: 'tower-best', translate: 'no' }, String(best))] : null) : 'Two players');
  }

  function showStart() {
    const start = btn({ label: duel?.resume ? 'Continue' : 'Start', icon: 'play', kind: 'primary', onclick: begin });
    fill(
      cover,
      h(
        'div',
        { class: 'tower-card' },
        h('p', { class: 'tower-how' }, 'Drop each ticket on the pile. What hangs over is torn off. Five perfect drops in a row make the ticket wider.'),
        duel ? duel.intro : solo ? paceChoice() : keyChoice(),
        start,
        h('p', { class: 'tower-hint' }, solo ? 'Space, Enter, a click or a tap drops the ticket.' : 'On a touch screen, each player taps their half.'),
      ),
    );
    cover.hidden = false;
    start.focus({ preventScroll: true });
  }

  /** Solo: the normal speed, or a slower one with its own best score. */
  function paceChoice() {
    const choose = (value) => {
      slow = value;
      store.set(PACE, slow);
      ready();
      cover.querySelector('.tower-pace [aria-pressed="true"]')?.focus();
    };
    return h(
      'div',
      { class: 'seg tower-pace', role: 'group', 'aria-label': 'Speed' },
      [[false, 'Normal'], [true, 'Slower']].map(([value, label]) =>
        h('button', { type: 'button', class: 'seg-btn', 'aria-pressed': String(slow === value), onclick: () => choose(value) }, label)),
    );
  }

  /** Two players: each key, and a button to choose another one. */
  function keyChoice() {
    return h(
      'div',
      { class: 'tower-keys' },
      seats.map((p, i) =>
        h(
          'div',
          { class: `tower-key-row p${i}` },
          h('span', { class: 'tower-key-who' }, p.name),
          h('kbd', { class: 'tower-key' }, keys[i].label),
          h(
            'button',
            {
              type: 'button', class: 'btn small', 'aria-label': `Change the key of player ${i + 1}`,
              onclick: (e) => {
                stopChoosing();
                choosing = { i, button: e.currentTarget };
                e.currentTarget.replaceChildren('Press a key');
                e.currentTarget.classList.add('waiting');
                say(`Player ${i + 1}: press your key`);
              },
              onblur: stopChoosing,
            },
            'Change',
          ),
        )),
    );
  }

  function stopChoosing() {
    if (!choosing) return;
    choosing.button.replaceChildren('Change');
    choosing.button.classList.remove('waiting');
    choosing = null;
  }

  function chooseKey(e) {
    const { i } = choosing;
    if (e.key === 'Tab') return; // moving on cancels, by the blur
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return stopChoosing();
    const label = keyLabel(e);
    if (!label) return;
    const other = keys[1 - i];
    // The other player's key: they swap.
    if (other.code === e.code) keys[1 - i] = keys[i];
    keys[i] = { code: e.code, label };
    store.set(KEYS, keys);
    choosing = null;
    fill(cover.querySelector('.tower-keys'), [...keyChoice().childNodes]);
    cover.querySelectorAll('.tower-keys button')[i].focus();
    showKeys();
    say('One minute, one key each');
  }

  function showKeys() {
    if (!solo) seats.forEach((p) => p.badge.replaceChildren(keys[p.i].label));
  }

  function begin() {
    timers.forEach(clearTimeout);
    timers.clear();
    stopChoosing();
    if (phase === 'over') deal();
    showKeys();
    stage.focus({ preventScroll: true });
    if (solo && !duel?.resume) play();
    else countdown();
  }

  function countdown() {
    setPhase('count');
    counting = COUNT * COUNT_STEP;
    fill(cover, h('strong', { class: 'tower-count', translate: 'no', 'aria-hidden': 'true' }, String(COUNT)));
    cover.hidden = false;
    say('Get ready');
    sound('count');
    wake(true);
  }

  function count(dt) {
    const before = Math.ceil(counting / COUNT_STEP);
    counting -= dt;
    const now = Math.ceil(counting / COUNT_STEP);
    if (now <= 0) return play();
    if (now === before) return;
    fill(cover, h('strong', { class: 'tower-count', translate: 'no', 'aria-hidden': 'true' }, String(now)));
    sound('count');
  }

  function play() {
    setPhase('play');
    cover.hidden = true;
    cover.replaceChildren();
    say(solo ? 'Drop the ticket on the pile' : 'Go!');
    sound('go');
    wake(true);
  }

  // ---------------------------------------------------------------- time

  /** Asks for the next frame. `fresh`: the time since the last one does not count. */
  function wake(fresh = false) {
    if (fresh) lastTime = performance.now();
    if (!raf && ui?.isOpen()) raf = requestAnimationFrame(frame);
  }

  /** The seconds since the last frame or press. Never backwards: a frame's time can be older than a press. */
  function elapsed(now) {
    const dt = Math.min(LONGEST_FRAME, Math.max(0, (now - lastTime) / 1000));
    lastTime = Math.max(lastTime, now);
    return dt;
  }

  function frame(now) {
    raf = 0;
    const dt = elapsed(now);
    if (phase === 'count') count(dt);
    else if (phase === 'play') advance(dt);
    const ahead = phase === 'play' ? Math.max(0, Math.min(1, due)) : 0;
    for (const p of seats) p.view.frame(dt, p.state.ended ? 0 : ahead);
    if (phase === 'play') bar.style.setProperty('transform', `scaleX(${Math.max(0, 1 - (clockTick() + ahead) / ROUND_TICKS)})`);
    if (phase === 'count' || phase === 'play' || (phase === 'over' && !seats.every((p) => p.view.settled))) wake();
  }

  function advance(dt) {
    due += dt * TICKS_PER_SECOND;
    while (due >= 1 && phase === 'play') tick(null);
  }

  /** The steps played so far: those of the player who is still in. */
  function clockTick() {
    return Math.max(...seats.map((p) => p.state.tick));
  }

  /** One step of the rules for everyone still in. `who`: the player who pressed, if any. */
  function tick(who) {
    due -= 1;
    stepGhost();
    for (const p of seats) {
      if (p.state.ended) continue;
      const { slide, tick: at } = p.state;
      const from = { x: slide.x, w: slide.w };
      for (const e of step(p.state, who === p)) {
        if (e.type !== 'end') p.presses.push(at);
        if (e.type === 'land') landed(p, e, from);
        else if (e.type === 'miss') missed(p, e);
      }
    }
    showTime();
    if (seats.every((p) => p.state.ended)) finish();
  }

  function press(p) {
    if (phase !== 'play' || p.state.ended) return;
    // Up to the moment of the press, then the press on the nearest step: at most 1/120 second away.
    advance(elapsed(performance.now()));
    if (due >= 0.5 && phase === 'play') tick(null);
    if (phase === 'play') tick(p);
    wake();
  }

  function showTime() {
    const seconds = Math.ceil((ROUND_TICKS - clockTick()) / TICKS_PER_SECOND);
    if (seconds === shownSecond) return;
    const first = shownSecond === null;
    shownSecond = seconds;
    time.replaceChildren(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    root.classList.toggle('hurry', seconds <= 10);
    if (first) bar.style.setProperty('transform', 'scaleX(1)');
    else if (seconds === 10) say('10 seconds left');
    else if (seconds <= 3 && seconds > 0) sound('count');
  }

  // ---------------------------------------------------------------- what happened

  /** The status line, read by screen readers: only what matters, a new line for every ticket would never stop. */
  function say(text) {
    fill(ui.status, text ? h('span', {}, text) : null);
  }

  function showScore(p) {
    p.score.replaceChildren(String(p.state.score));
    // At five the ticket widens: show the full row for that ticket, then start over.
    const lit = p.state.streak && p.state.streak % STREAK === 0 ? STREAK : p.state.streak % STREAK;
    [...p.pips.children].forEach((pip, i) => pip.classList.toggle('on', i < lit));
  }

  function landed(p, e, from) {
    p.view.landed(e, from);
    showScore(p);
    sound('drop');
    if (e.perfect) sound('chime', e.streak);
    if (e.cut) sound('tear');
    if (e.grew) sound('wider');
    if (duel) progress();
    const who = solo ? '' : `${p.name}: `;
    if (duel?.toBeat != null && p.state.score > duel.toBeat && p.state.score - e.points <= duel.toBeat) {
      p.el.classList.add('ahead');
      return say('You’re ahead!');
    }
    if (e.grew) say(`${who}five in a row, a wider ticket`);
    else if (p.state.height % 10 === 0) say(`${who}${tickets(p.state.height)}`);
  }

  function missed(p, e) {
    p.view.missed(e);
    sound('fall');
    p.el.classList.add('out');
    if (!solo && seats.some((other) => !other.state.ended)) say(`${p.name} is out`);
  }

  // ---------------------------------------------------------------- the end

  function finish() {
    setPhase('over');
    bar.style.setProperty('transform', `scaleX(${1 - clockTick() / ROUND_TICKS})`);
    pressedAt = performance.now();
    seats.forEach((p) => p.view.finish());
    let show;
    if (duel) {
      const { state, presses } = seats[0];
      const { score, height, perfects, ended } = state;
      say(`${ended === 'time' ? 'Time’s up!' : 'Missed!'} ${points(score)}`);
      const reveal = duel.onEnd({ rules: RULES_VERSION, seed: state.seed, presses: [...presses], score, height, perfects, ended });
      show = () => reveal({ show: showNodes, say, isOpen: ui.isOpen, close: ui.close });
    } else if (solo) {
      const { state, presses } = seats[0];
      const { score, height, perfects, ended, tick: ticks } = state;
      if (!slow) last = { rules: RULES_VERSION, seed: state.seed, presses, score, height, perfects, ended, ticks };
      const best = bestTower(slow);
      const record = score > best.score;
      if (record) store.set(BEST, { ...store.get(BEST), [slow ? 'slow' : 'normal']: { score, height } });
      say(`${record ? 'New best!' : ended === 'time' ? 'Time’s up!' : 'Missed!'} ${points(score)}`);
      show = () => soloResult(state, record ? score : best.score, record);
    } else {
      const [a, b] = seats;
      const winner = a.state.score === b.state.score ? null : a.state.score > b.state.score ? a : b;
      say(winner ? `${winner.name} wins!` : 'It’s a tie!');
      show = () => duoResult(winner);
    }
    later(END_MS, () => {
      show();
      settle();
    });
    wake();
  }

  function soloResult({ score, height, perfects, ended }, best, record) {
    showHead();
    showResult(
      h('h3', { class: 'tower-verdict' }, ended === 'time' ? 'A whole minute!' : height >= 10 ? 'Nice tower' : 'Round over'),
      h('p', { class: 'tower-total' }, h('strong', { translate: 'no' }, String(score)), ' ', h('span', {}, score === 1 ? 'point' : 'points')),
      h('p', { class: 'tower-detail' }, h('span', {}, tickets(height)), ' · ', h('span', {}, `${perfects} perfect`)),
      record ? null : h('p', { class: 'tower-detail' }, `Your best: ${best}`),
      'Speed',
      record ? { seat: seats[0], text: 'New best' } : null,
    );
    if (record) sound('win');
  }

  function duoResult(winner) {
    const [a, b] = seats;
    winner?.el.classList.add('won');
    showResult(
      h('h3', { class: `tower-verdict${winner ? ` p${winner.i}` : ''}` }, winner ? `${winner.name} wins!` : 'It’s a tie!'),
      h('p', { class: 'tower-total versus', translate: 'no' }, h('strong', { class: 'p0' }, String(a.state.score)), ' – ', h('strong', { class: 'p1' }, String(b.state.score))),
      h('p', { class: 'tower-detail' }, h('span', {}, tickets(a.state.height)), ' – ', h('span', {}, tickets(b.state.height))),
      null,
      'Keys',
      winner ? { seat: winner, text: 'Winner' } : null,
    );
    sound(winner ? 'win' : 'draw');
  }

  function showResult(title, total, detail, best, options, stamp) {
    root.classList.add('over');
    fill(
      result,
      title,
      total,
      detail,
      best,
      h(
        'div',
        { class: 'tower-actions' },
        btn({ label: 'Play again', icon: 'refresh-cw', kind: 'primary', onclick: begin }),
        btn({ label: options, icon: 'sliders-horizontal', kind: 'quiet', onclick: ready }),
      ),
      ideaLine('tower', ui.close),
    );
    result.hidden = false;
    if (stamp) stamp.seat.el.append(h('div', { class: 'stamp tower-stamp', 'aria-hidden': 'true' }, stamp.text));
  }

  /** For a duel: fills the result, as often as needed. `towers`: both towers, in place of the one just played. */
  function showNodes(nodes, towers = null) {
    root.classList.add('over');
    if (towers) {
      stage.hidden = true;
      stage.after(towers.el);
      towers.play();
      towers.el.addEventListener('pointerdown', towers.skip);
      seats[0].view.skip();
      shown = towers;
    }
    fill(result, nodes);
    result.hidden = false;
    settle();
  }

  /** True for a moment after the end: the result is not there yet, or someone is still pressing. */
  function resting() {
    return result.hidden || result.classList.contains('fresh');
  }

  /** The buttons wake up only once nobody is still pressing to drop a ticket. */
  function settle() {
    const wait = pressedAt + QUIET_MS - performance.now();
    result.classList.toggle('fresh', wait > 0);
    if (wait > 0) later(wait, settle);
    else if (!result.contains(document.activeElement)) result.querySelector('.btn.primary')?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- keys, fingers and pauses

  function onKey(e) {
    if (choosing) return chooseKey(e);
    if (e.key === 'Escape' || e.key === 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    const drops = e.code === 'Space' || e.key === 'Enter';
    const p = solo ? (drops ? seats[0] : null) : seats[keys.findIndex((k) => k.code === e.code)];
    const onButton = e.target instanceof Element && e.target.closest('button');
    if (phase === 'over') {
      seats.forEach((s) => s.view.skip());
      wake();
      // Late presses of the round: they must not reach "Play again".
      if (resting() && (p || drops) && !onButton) {
        pressedAt = performance.now();
        e.preventDefault();
      }
      return;
    }
    if (phase !== 'play' && phase !== 'count') return;
    if (drops && onButton) return; // the sound or the close button, reached with Tab
    if (!p && !drops) return;
    e.preventDefault();
    e.stopPropagation();
    if (p && !e.repeat) press(p);
  }

  function onPointer(e) {
    if (e.button) return;
    if (phase === 'over') {
      pressedAt = performance.now();
      seats.forEach((p) => p.view.skip());
      wake();
      return;
    }
    if (phase !== 'play') return;
    e.preventDefault();
    stage.focus({ preventScroll: true });
    const box = stage.getBoundingClientRect();
    press(solo ? seats[0] : seats[e.clientX < box.left + box.width / 2 ? 0 : 1]);
  }

  function onHidden() {
    if (document.hidden) pause();
  }

  /** The window is hidden or another one took over: the round waits, to the exact step. */
  function pause() {
    if (phase !== 'play' && phase !== 'count') return;
    setPhase('pause');
    due = Math.min(due, 0);
    progress();
    const go = btn({ label: 'Continue', icon: 'play', kind: 'primary', onclick: () => {
      stage.focus({ preventScroll: true });
      countdown();
    } });
    fill(cover, h('div', { class: 'tower-card' }, h('strong', { class: 'tower-paused' }, 'Paused'), go));
    cover.hidden = false;
    say('Paused');
    go.focus({ preventScroll: true });
  }
}

// ---------------------------------------------------------------- towers already built

/** Builds a known round in `view`, up to a step, without playing it. */
function replay(view, state, presses, until = ROUND_TICKS) {
  const at = new Set(presses);
  while (!state.ended && state.tick < until) {
    const from = { x: state.slide.x, w: state.slide.w };
    for (const e of step(state, at.has(state.tick))) if (e.type === 'land') view.landed(e, from);
  }
  view.still();
}

/**
 * Two finished towers side by side: yours in purple, your friend's in red. `mine` and `theirs`: `{ presses, score }`.
 * Returns { el, play, skip, destroy }: `play` takes a last look at both, from the bottom up.
 */
export function twoTowers(seed, mine, theirs, name) {
  let raf = 0;
  let last = 0;
  const views = [];
  const side = (run, who, cls, won) => {
    const canvas = h('canvas', { class: 'tower-canvas', 'aria-hidden': 'true' });
    const el = h('div', { class: `tower-seat ${cls}` }, canvas, h('div', { class: 'tower-hud' },
      h('span', { class: 'tower-who' }, who), h('span', { class: 'tower-points' }, h('strong', { class: 'tower-score', translate: 'no' }, String(run.score)))),
    won ? h('div', { class: 'stamp tower-stamp', 'aria-hidden': 'true' }, 'Winner') : null);
    views.push({ view: new TowerView(canvas), run });
    return el;
  };
  const el = h('div', { class: 'tower-seats two still' },
    side(mine, h('span', {}, 'You'), 'p1', mine.score > theirs.score),
    side(theirs, h('span', { translate: 'no' }, name), 'p0', theirs.score > mine.score));
  function frame(now) {
    raf = 0;
    const dt = Math.min(LONGEST_FRAME, Math.max(0, (now - last) / 1000));
    last = now;
    for (const { view } of views) view.frame(dt);
    if (!views.every(({ view }) => view.settled)) raf = requestAnimationFrame(frame);
  }
  return {
    el,
    play() {
      for (const { view, run } of views) {
        const state = newTower(seed);
        view.reset(state);
        replay(view, state, run.presses);
        view.finish();
      }
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    skip: () => views.forEach(({ view }) => view.skip()),
    destroy() {
      cancelAnimationFrame(raf);
      views.forEach(({ view }) => view.destroy());
    },
  };
}

// ---------------------------------------------------------------- the ticket on the Games page

// A round under way, for the picture: a few good drops, a few less good.
const SAMPLE = { seed: 7, presses: [85, 165, 236, 305, 379, 457, 530], until: 585 };

let promo = null;

/** The Ticket Tower panel of the Games page. `duels`: `{ ready, onclick }` adds "Challenge a friend" once
 *  `ready()` says that duels can be used. */
export function renderTower(box, duels = null) {
  const canvas = h('canvas', { class: 'tower-canvas' });
  const best = bestTower().score;
  const open = (players) => openTower({ players, onClose: () => box.isConnected && renderTower(box, duels) });
  const play = btn({ label: 'Play', icon: 'play', small: true, onclick: () => open(1) });
  const two = btn({ label: 'Two players', icon: 'users', small: true, onclick: () => open(2) });
  fill(
    box,
    h('div', { class: 'tower-promo-stub', 'aria-hidden': 'true' }, canvas),
    h(
      'div',
      { class: 'tower-promo-main' },
      h('h2', {}, 'Ticket Tower'),
      h('p', { class: 'hint' }, 'Stack the tickets for one minute, with one button. What hangs over is torn off.'),
      best ? h('p', { class: 'tower-promo-best' }, h('span', {}, 'Your best'), ' ', h('strong', { translate: 'no' }, String(best))) : null,
      h('div', { class: 'tower-promo-actions' }, play, two),
    ),
  );
  // Only where the server has duels, and for someone signed in. Until then the panel stays exactly as it was.
  Promise.resolve(duels?.ready()).then((ready) => {
    if (ready && two.isConnected) two.after(btn({ label: 'Challenge a friend', icon: 'swords', small: true, onclick: duels.onclick }));
  });
  promo?.destroy();
  promo = new TowerView(canvas);
  const state = newTower(SAMPLE.seed);
  promo.reset(state);
  replay(promo, state, SAMPLE.presses, SAMPLE.until);
}
