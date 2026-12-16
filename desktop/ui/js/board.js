// "Surprise me": a split-flap departure board. The titles that were on screen clatter past, then every
// letter locks onto the pick. It never slows down next to another idea ("so close!"): that's a slot
// machine trick. Decorative: the ticket that follows says the result, and reduced motion skips the board.

import { h } from './dom.js';
import { locale } from './i18n.js';
import { sound } from './play/sound.js';

const TICK_MS = 55;
/** How long one title goes past before the next one, in ticks. */
const PASS_TICKS = 5;
/** From the first letter that locks to the last, in ticks. */
const LOCK_TICKS = 14;
/** Time to read the finished board before the ticket is issued. */
const HOLD_MS = 320;

const GAP = 4;
const ROW_GAP = 8;
/** Above the first row, and below the last. */
const MARGIN = 34;
const MIN_ROWS = 5;
const MAX_COLS = 26;

/** A title as `rows` rows of exactly `cols` capital letters, cut between words and centred.
    Near the top of a tall board, so that a phone shows it without scrolling. */
function layout(title, cols, rows) {
  const lines = [];
  for (const word of title.toLocaleUpperCase(locale()).split(/\s+/).filter(Boolean)) {
    const letters = [...word];
    const last = lines.at(-1);
    if (last && last.length + 1 + letters.length <= cols) last.push(' ', ...letters);
    // A word longer than the board goes on over several lines.
    else while (letters.length) lines.push(letters.splice(0, cols));
  }
  if (lines.length > rows) {
    lines.length = rows;
    lines[rows - 1] = [...lines[rows - 1].slice(0, cols - 3), '.', '.', '.'];
  }
  const above = Math.min(2, Math.floor((rows - lines.length) / 2));
  return Array.from({ length: rows }, (_, r) => {
    const line = lines[r - above] ?? [];
    const left = Math.floor((cols - line.length) / 2);
    return Array.from({ length: cols }, (_, c) => line[c - left] ?? ' ');
  }).flat();
}

/**
 * Starts the board in `box`, `height` px tall (the ticket it takes the place of), with the titles that
 * go past. `land(title, height)` locks it onto the pick and resolves once the ticket can be issued;
 * `skip()` (also a click) goes straight there, even when the pick isn't known yet; `stop()` drops it.
 */
export function departureBoard(box, titles, height = 390) {
  const width = box.clientWidth;
  const flap = width < 560 ? 17 : width < 1000 ? 26 : 36;
  const cols = Math.min(MAX_COLS, Math.floor((width - 24 + GAP) / (flap + GAP)));
  const flapHeight = Math.round(flap * 1.2 + 15);
  const rows = Math.max(MIN_ROWS, Math.floor((height - 2 * MARGIN + ROW_GAP) / (flapHeight + ROW_GAP)));
  const passing = (titles.length ? titles : ['freetime']).map((title) => layout(title, cols, rows));
  const flaps = passing[0].map(() => h('span', { class: 'flap' }, ' '));
  const el = h(
    'div',
    { class: 'departures', 'aria-hidden': 'true', translate: 'no', vars: { '--cols': cols, '--flap': `${flap}px`, '--flap-height': `${flapHeight}px` }, onclick: skip },
    flaps,
  );
  el.style.height = `${height}px`;
  box.replaceChildren(el);

  const started = performance.now();
  // By the clock, not by the number of calls: a busy or hidden page doesn't make it longer.
  const ticks = () => Math.floor((performance.now() - started) / TICK_MS);
  const timer = setInterval(turn, TICK_MS);
  let target = null; // the pick's letters
  let lockFrom = 0;
  let skipped = false;
  let holding = null;
  let done = null;

  function put(i, letter) {
    if (flaps[i].textContent === letter) return false;
    flaps[i].textContent = letter;
    flaps[i].animate([{ transform: 'perspective(300px) rotateX(-82deg)' }, { transform: 'none' }], { duration: 75, easing: 'ease-out' });
    return true;
  }

  function turn() {
    const tick = ticks();
    const title = passing[Math.floor(tick / PASS_TICKS) % passing.length];
    let moved = false;
    let left = flaps.length;
    for (let i = 0; i < flaps.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      if (target && tick >= lockFrom + Math.round((col / cols) * (LOCK_TICKS - 2)) + (row % 3)) {
        moved = put(i, target[i]) || moved;
        left -= 1;
      } else if ((tick + col + row) % 2 === 0) {
        // Half of the flaps per tick: it ripples, and it's lighter on small laptops. One tick in two
        // shows the title itself, the other a letter from further along, as if the flap was passing it.
        moved = put(i, title[tick % 4 < 2 ? i : (i + 7) % title.length]) || moved;
      }
    }
    if (!left) {
      clearInterval(timer);
      holding = setTimeout(finish, HOLD_MS);
    }
    // Silent once you've gone to another page.
    if ((moved || !left) && el.offsetParent) sound(left ? 'flap' : 'clack');
  }

  function finish() {
    clearInterval(timer);
    clearTimeout(holding);
    done?.();
  }

  function skip() {
    skipped = true;
    if (done) finish();
  }

  return {
    skip,
    stop: finish, // nobody is left waiting for a board that's gone
    land(title, newHeight) {
      return new Promise((resolve) => {
        done = resolve;
        if (skipped) return finish();
        target = layout(title, cols, rows);
        lockFrom = ticks() + 1;
        el.style.height = `${newHeight}px`;
      });
    },
  };
}
