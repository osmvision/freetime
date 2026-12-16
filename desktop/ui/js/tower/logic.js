// The rules of Ticket Tower, alone: no imports, no clock, no luck, no DOM, whole numbers only. The same seed and
// the same presses give the same tower in a browser, in Node and on the server, which replays duels with a copy
// of this file. Change a rule or a number below and RULES_VERSION must go up, or old runs would replay wrong.
//
// Lengths are in small units: a ticket starts about 4000 wide, and x is its left edge, with 0 in the middle of
// the field. A tick is 1/60 second, whatever the screen does.

export const RULES_VERSION = 1;
export const TICKS_PER_SECOND = 60;
export const ROUND_TICKS = 3600;
/** A ticket cannot be dropped in its first ARRIVAL_TICKS, so a round never holds more drops than this. */
export const MAX_PRESSES = 200;

/** A double press does not waste the next ticket: it is still arriving. 3600 / 18 = MAX_PRESSES. */
export const ARRIVAL_TICKS = 18;
/** How far the middle of a sliding ticket goes to each side. */
export const REACH = 5400;
/** The tower never grows past this width, nor outside the middle of the field. */
export const MAX_WIDTH = 4800;
/** This close, it is perfect: the ticket snaps into place and nothing is torn. */
export const PERFECT = 130;
/** This many perfect drops in a row make the ticket wider by GROWTH. */
export const STREAK = 5;
export const GROWTH = 600;

// Speed, in units per tick: it climbs by less and less, from FIRST_SPEED towards LAST_SPEED. At ticket HALFWAY,
// half of the climb is done.
const FIRST_SPEED = 70;
const LAST_SPEED = 140;
const HALFWAY = 45;

// What the seed decides. Each group of four tickets holds the same four speeds (in percent) and two starts on
// each side, in another order: every seed is different, none is harder.
const VARIATION = [-9, -3, 3, 9];
const WIDTHS = [3800, 3900, 4000, 4100, 4200];

const whole = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;

/** The next number from 0 to below `n`. Only tickets draw from it, never presses. */
function draw(state, n) {
  state.rng = (state.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(state.rng ^ (state.rng >>> 15), 1 | state.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}

function shuffled(state, list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = draw(state, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The speed of ticket `n` (from 0) before the seed's variation. */
function speedOf(n) {
  return FIRST_SPEED + Math.floor(((LAST_SPEED - FIRST_SPEED) * n) / (n + HALFWAY));
}

/** Brings in the next ticket, as wide as the top of the tower. */
function arrive(state) {
  const n = state.height;
  if (n % 4 === 0) {
    state.sides = shuffled(state, [-1, -1, 1, 1]);
    state.speeds = shuffled(state, VARIATION);
  }
  const side = state.sides[n % 4];
  const { w } = state.tickets[n];
  const speed = Math.floor((speedOf(n) * (100 + state.speeds[n % 4]) * state.pace) / 10000);
  state.slide = { x: side * REACH - Math.floor(w / 2), w, dir: -side, speed, age: 0 };
}

/**
 * A tower of one ticket, with the first one to drop on its way in. `seed`: a whole number from 0 to 4294967295.
 * `pace` (in percent) is for the slower solo game only: `simulate`, and so every duel, plays at 100.
 *
 * In the state, `tickets[0]` is the ticket the tower stands on and `tickets[height]` is the top; each is
 * `{ x, w, perfect }`. `slide` is the ticket in the air, or null once the round has `ended` ('miss' or 'time').
 */
export function newTower(seed, pace = 100) {
  if (!whole(seed, 4294967295)) throw new RangeError('The seed must be a whole number from 0 to 4294967295.');
  if (!whole(pace, 100) || pace < 25) throw new RangeError('The pace must be a whole number from 25 to 100.');
  const state = {
    seed, pace, tick: 0, ended: null, score: 0, height: 0, perfects: 0, streak: 0,
    tickets: [], slide: null, rng: seed | 0, sides: [], speeds: [],
  };
  const w = WIDTHS[draw(state, WIDTHS.length)];
  state.tickets.push({ x: -w / 2, w, perfect: false });
  arrive(state);
  return state;
}

/**
 * Plays one tick, in place: first the press, on the ticket exactly where it was last drawn, then the movement.
 * Returns the events of this tick, usually none:
 *   { type: 'land', tick, ticket, perfect, streak, points, cut, grew }
 *       `ticket` is what stays. `cut` is the piece torn off, `{ x, w, side }` (side -1 left, 1 right), or null.
 *       `grew` is how much wider five in a row made it, or 0.
 *   { type: 'miss', tick, piece, side }   the whole ticket fell beside the tower
 *   { type: 'end', tick, ended }          'miss' or 'time'
 * A press while a ticket is still arriving does nothing, and gives no event.
 */
export function step(state, pressed) {
  if (state.ended) return [];
  const events = [];
  const { tick } = state;
  if (pressed && state.slide.age >= ARRIVAL_TICKS) events.push(drop(state));
  else move(state.slide);
  state.tick += 1;
  if (!state.ended && state.tick >= ROUND_TICKS) state.ended = 'time';
  if (state.ended) {
    state.slide = null;
    events.push({ type: 'end', tick, ended: state.ended });
  }
  return events;
}

/** One tick of movement, back and forth. A bounce keeps the distance: nothing is lost at the edges. */
function move(s) {
  s.age += 1;
  s.x += s.dir * s.speed;
  const over = s.dir * (s.x + Math.floor(s.w / 2)) - REACH;
  if (over > 0) {
    s.x -= 2 * s.dir * over;
    s.dir = -s.dir;
  }
}

function drop(state) {
  const { tick, slide: s } = state;
  const top = state.tickets[state.height];
  const off = s.x - top.x;
  const side = off < 0 ? -1 : 1;
  const gap = Math.abs(off);
  if (gap >= s.w) {
    state.ended = 'miss';
    return { type: 'miss', tick, piece: { x: s.x, w: s.w }, side };
  }
  const perfect = gap <= PERFECT;
  let cut = null;
  let grew = 0;
  let { x, w } = top;
  if (perfect) {
    state.perfects += 1;
    state.streak += 1;
    if (state.streak % STREAK === 0) {
      grew = Math.min(GROWTH, MAX_WIDTH - w);
      w += grew;
      // Wider on both sides, but never outside the middle of the field.
      x = Math.max(-MAX_WIDTH / 2, Math.min(MAX_WIDTH / 2 - w, x - Math.floor(grew / 2)));
    }
  } else {
    state.streak = 0;
    w -= gap;
    if (side > 0) x = s.x;
    cut = { x: side > 0 ? x + w : s.x, w: gap, side };
  }
  const points = perfect ? 2 : 1;
  const ticket = { x, w, perfect };
  state.tickets.push(ticket);
  state.height += 1;
  state.score += points;
  arrive(state);
  return { type: 'land', tick, ticket, perfect, streak: state.streak, points, cut, grew };
}

/**
 * Replays a round from its seed and the ticks of its presses, and gives its result. Throws on anything that is
 * not a possible round.
 */
export function simulate(seed, presses) {
  const state = newTower(seed);
  if (!Array.isArray(presses)) throw new TypeError('The presses must be a list.');
  if (presses.length > MAX_PRESSES) throw new RangeError('Too many presses.');
  for (let i = 0; i < presses.length; i++) {
    if (!whole(presses[i], ROUND_TICKS - 1)) throw new RangeError('A press must be a whole number from 0 to 3599.');
    if (i && presses[i] <= presses[i - 1]) throw new RangeError('The presses must be in order.');
  }
  let next = 0;
  while (!state.ended) {
    const pressed = next < presses.length && presses[next] === state.tick;
    if (pressed) next += 1;
    step(state, pressed);
  }
  if (next < presses.length) throw new RangeError('A press after the end of the round.');
  return { score: state.score, height: state.height, perfects: state.perfects, ended: state.ended, ticks: state.tick };
}
