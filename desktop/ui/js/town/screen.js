// Your town, in its own window: press to place, press again to build up, drag to go on, put away, undo. Every press is
// on the screen at once and on the disk right after (store.js), so closing the window loses nothing.

import { errText, fill, h, icon, reducedMotion } from '../dom.js';
import { gameWindow } from '../game-window.js';
import { soundToggle } from '../play/screen.js';
import { setSound, sound, soundChosen } from '../play/sound.js';
import { CH, piece } from './art.js';
import { PIECE_NAMES, REACTION_NAMES } from './names.js';
import { FREE, LANDMARKS, TALL, addFound, changes, create, look, place, press, putAway, putBack, tray } from './rules.js';
import { draw, drawPiece, mountSheet, nightNow, spot } from './sheet.js';
import { changeTown, openTown } from './store.js';

const SHEET = 0; // One sheet for now.
const LONG_PRESS = 450, WAVE = 65, UNDO_MAX = 300;
const MOVES = {
  // Opened from its base like a pop-up card: flat, a little too tall, a little too short, right.
  unfold: [430, [
    { transform: 'skewX(-24deg) scale(1.06, 0)' },
    { transform: 'skewX(5deg) scale(.95, 1.17)', offset: 0.42 },
    { transform: 'skewX(-2deg) scale(1.04, .92)', offset: 0.68 },
    { transform: 'scale(.99, 1.03)', offset: 0.86 },
    { transform: 'none' },
  ]],
  answer: [330, [
    { transform: 'scale(1.05, .5)' },
    { transform: 'scale(.96, 1.14)', offset: 0.45 },
    { transform: 'scale(1.02, .95)', offset: 0.74 },
    { transform: 'none' },
  ]],
  nudge: [190, [{ transform: 'none' }, { transform: 'translateY(-3px) scale(.99, 1.03)', offset: 0.4 }, { transform: 'none' }]],
  lay: [260, [{ transform: 'scale(.3)', opacity: 0.3 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.55 }, { transform: 'none' }]],
  relay: [240, [{ transform: 'scale(.9)' }, { transform: 'scale(1.03)', offset: 0.5 }, { transform: 'none' }]],
  cast: [300, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'none', opacity: 1 }]],
};
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The shape of a first sheet: that of this window, with squares big enough for a finger. */
export function sheetShape() {
  const across = innerWidth - 40, down = innerHeight - 270;
  if (across > down) return [14, 8];
  return [7, Math.max(8, Math.min(12, Math.floor(((down / across) * 730 - 95) / CH)))];
}

function move(el, name) {
  if (reducedMotion()) return;
  const [duration, frames] = MOVES[name];
  el.animate(frames, { duration, easing: 'cubic-bezier(.2, .7, .3, 1)' });
}

/** Opens the window; `onClose` runs once it is closed. Rejects when there is a town that can't be shown. */
export async function openTownWindow({ onClose = null } = {}) {
  let late = null;
  const opened = await openTown(...sheetShape(), (more) => late?.(more));
  let town = opened.town;
  if (!town) throw new Error('This town was made by a newer freetime. Update the app to open it.');
  const readOnly = opened.state === 'newer';

  let kind = 'house'; // the piece in hand, or 'away'
  let strokes = []; // what each stroke changed: [[square, what stood there], ...]
  let stroke = null; // the one under way
  let saving = 0; // presses on their way to the disk
  let hover = -1, behind = -1, byKeys = false;
  const cellsNow = () => town.sheets[SHEET].cells;
  const { w, h: rows } = town.sheets[SHEET];
  const middle = (rows >> 1) * w + (w >> 1);
  let cursor = middle;

  const nightBtn = h('button', { type: 'button', class: 'quiz-close', 'aria-label': 'Night', title: 'Night', onclick: () => setNight(!view.night, true) });
  const undoBtn = h('button', { type: 'button', class: 'quiz-close', 'aria-label': 'Undo', title: 'Undo', disabled: true, onclick: undo }, icon('undo-2'));
  let speaker = soundToggle();
  const win = gameWindow({
    name: 'Your town',
    iconName: 'building-2',
    className: 'town-window',
    actions: [undoBtn, nightBtn, speaker],
    busy: () => true, // a press that just misses the sheet must not close it
    onClose: () => {
      view.stop();
      onClose?.();
    },
  });
  const stage = h('div', { class: 'town-stage town-art', role: 'application', tabindex: '0', 'aria-label': 'Your town', 'aria-describedby': 'town-keys' });
  const trayBox = h('div', { class: 'town-tray', role: 'group', 'aria-label': 'Pieces', hidden: readOnly });
  const said = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  win.card.classList.add('town-art');
  win.area.append(
    stage,
    trayBox,
    h('p', { class: 'visually-hidden', id: 'town-keys' }, 'Arrows move, Enter places, Delete puts away, Control Z undoes.'),
    said,
  );
  const view = mountSheet(stage, town.sheets[SHEET]);

  // ---------------------------------------------------------------- what the window says

  const tell = (...parts) => fill(win.status, parts.map((p) => [typeof p === 'string' ? h('span', {}, p) : p, ' ']));

  function greet() {
    if (readOnly) tell('This town was made by a newer freetime. You can only look at it.');
    else if (opened.state === 'restored') tell('Your town was damaged. This is how it was just before.');
    else if (opened.state === 'lost') tell('Your town could not be read. The damaged file is kept aside.');
    else if (!cellsNow().some(Boolean)) tell('Press the sheet to place a piece. Neighbours answer.');
    else tell();
  }

  /** Sound carries half of the pleasure, and it is off until someone says yes: the first piece asks, once. */
  function askSound() {
    const answer = (on) => {
      setSound(on);
      const next = soundToggle();
      speaker.replaceWith(next);
      speaker = next;
      tell();
      stage.focus({ preventScroll: true });
      if (on) sound('place');
    };
    tell(
      h('button', { type: 'button', class: 'btn small', onclick: () => answer(true) }, icon('volume-2'), h('span', {}, 'Turn sound on')),
      h('button', { type: 'button', class: 'btn small quiet', onclick: () => answer(false) }, 'No thanks'),
    );
  }

  // ---------------------------------------------------------------- drawing a change

  /** A piece that leaves folds back down into the sheet. It is already gone from the town. */
  function fold(i, markup) {
    if (reducedMotion()) return;
    const ghost = view.cells[i].stand.cloneNode(false);
    draw(ghost, markup);
    ghost.classList.add('tw-leaving');
    view.cells[i].stand.parentNode.append(ghost);
    ghost.animate([{ transform: 'none' }, { transform: 'skewX(16deg) scale(1.05, 0)' }], { duration: 170, easing: 'ease-in' })
      .onfinish = () => ghost.remove();
  }

  /** Shows `next`: the pressed square at once, then every square that answers, outwards, in a quick wave. */
  function show(next, from) {
    const before = view.views;
    town = next;
    view.views = look(town.sheets[SHEET]);
    const list = changes(before, view.views, w, from);
    let answers = 0;
    for (const { i, distance } of list) {
      const c = view.cells[i], after = view.views[i], fresh = before[i]?.k !== after?.k;
      const paint = () => {
        const old = c.drawn;
        view.paint(i);
        if (old.stand && !c.drawn.stand) fold(i, old.stand);
        if (old.ground !== c.drawn.ground) move(c.ground, fresh ? 'lay' : 'relay');
        if (old.stand !== c.drawn.stand) move(c.stand, fresh || i === from ? 'unfold' : 'answer');
        if (old.shadow !== c.drawn.shadow) move(c.shade, 'cast');
      };
      const wait = 30 + distance * WAVE;
      clearTimeout(c.timer);
      if (i === from || reducedMotion()) paint();
      else c.timer = setTimeout(paint, wait);
      if (i !== from && answers < 8) sound('answer', { n: answers, at: (wait + answers++ * 14) / 1000 });
    }
    // The table shakes: what stands next to the press jumps a little even when it has nothing to say.
    const changed = new Set(list.map((c) => c.i));
    for (const j of [from - 1, from + 1, from - w, from + w]) {
      if (view.cells[j] && Math.abs((j % w) - (from % w)) <= 1 && !changed.has(j)) move(view.cells[j].stand, 'nudge');
    }
    view.animateLife();
    drawTray();
    spots();
    return list.flatMap((c) => c.gained);
  }

  /**
   * One change: on the screen at once, then on the disk. What comes back from the disk wins, since another window may
   * have changed the town too. False when there was nothing to do.
   */
  function change(work, from) {
    const next = work(town);
    if (next === town) return false;
    const gained = show(next, from).filter((r) => !town.found.includes(r));
    town = addFound(town, gained);
    if (gained.length) tell('New in your town:', h('strong', {}, REACTION_NAMES[gained.at(-1)]));
    saving++;
    changeTown((t) => addFound(work(t), gained)).then(
      (saved) => {
        if (--saving || stroke) return;
        if (JSON.stringify(saved.sheets) !== JSON.stringify(town.sheets)) show(saved, from);
        town = saved;
        drawTray();
      },
      async (e) => {
        saving--;
        const real = await openTown().catch(() => null); // back to what is really saved
        if (real?.town) show(real.town, from);
        tell(errText(e));
      },
    );
    return true;
  }

  // ---------------------------------------------------------------- presses

  const remember = (i) => {
    if (!stroke.was.some(([j]) => j === i)) stroke.was.push([i, cellsNow()[i]]);
  };
  const drawUndo = () => { undoBtn.disabled = readOnly || !strokes.length; };

  /** The end of a stroke. A whole drag is undone in one go. */
  function keep() {
    if (stroke.was.length) strokes = [...strokes, stroke.was].slice(-UNDO_MAX);
    stroke = null;
    drawUndo();
  }

  function put(i) {
    if (readOnly) return;
    if (!change((t) => place(t, SHEET, i, kind), i)) {
      sound('tap');
      move(view.cells[i].stand, 'nudge');
      if (stroke.was.length === 1) tell('None left to place.', 'You earn one by doing something real.');
      return;
    }
    sound('place', cellsNow()[i].n);
    if (!reducedMotion()) {
      view.scene.animate([{ transform: 'none' }, { transform: 'translateY(2.5px)', offset: 0.25 }, { transform: 'none' }], { duration: 120 });
    }
  }

  /** One square of a stroke. What stood there is noted first, for Undo, and forgotten if nothing changed. */
  function act(i, away) {
    if (readOnly || (away && !cellsNow()[i])) return;
    const noted = stroke.was.length, stood = cellsNow()[i], first = !cellsNow().some(Boolean);
    remember(i);
    if (away) {
      if (change((t) => putAway(t, SHEET, i), i)) sound('away');
    } else put(i);
    if (cellsNow()[i] === stood) stroke.was.length = noted;
    else if (first && !soundChosen()) askSound();
    else if (first) greet();
  }

  function undo() {
    const was = strokes.at(-1);
    if (!was || stroke) return;
    strokes = strokes.slice(0, -1);
    drawUndo();
    sound('away');
    tell();
    change((t) => putBack(t, SHEET, was), was[0][0]);
  }

  // ---------------------------------------------------------------- the dotted square, and what would stand there

  const dotted = (i, cls) => `<rect class="tw-dotted ${cls}" transform="${spot(i, w)}" x="7" y="6" width="86" height="70" rx="6"/>`;

  function spots() {
    const target = byKeys ? cursor : hover, cells = cellsNow();
    let under = '';
    if (target < 0 && !readOnly && !cells.some(Boolean)) under = dotted(middle, 'tw-invite');
    if (target >= 0 && !cells[target] && !readOnly && kind !== 'away') {
      under = dotted(target, 'tw-here');
      if (!view.views[target]) {
        const ghost = piece(look(press(create(3, 3), 4, kind, 'x'))[4]);
        under += `<g class="tw-ghost" transform="${spot(target, w)}">${ghost.ground}${ghost.stand}</g>`;
      }
    }
    draw(view.spots, under);
    draw(view.over, byKeys ? dotted(cursor, 'tw-cursor') : '');
    const ground = byKeys ? cursor : behind;
    view.cells.forEach((c, i) => {
      const g = c.stand.parentNode.classList;
      g.toggle('tw-up', !byKeys && i === hover && !!cells[i]);
      g.toggle('tw-marked', target === i && kind === 'away' && !!cells[i]);
      // A tower in front of the square you are on turns to tracing paper.
      g.toggle('tw-thin', ground >= 0 && i === ground + w && cells[i]?.n >= TALL);
    });
  }

  // ---------------------------------------------------------------- mouse, pen and touch

  function pieceAt(event) {
    const g = document.elementFromPoint(event.clientX, event.clientY)?.closest('.tw-stand [data-i]');
    return g && stage.contains(g) ? Number(g.dataset.i) : view.point(event);
  }

  /** The square a press is meant for. A roof hides the front of the empty square behind it: only the same kind of piece
      builds it up there, anything else goes to the empty square instead of replacing the house. */
  function cellAt(event) {
    const on = pieceAt(event), ground = view.point(event), cells = cellsNow();
    if (kind === 'away') return on;
    return on !== ground && ground >= 0 && !cells[ground] && cells[on]?.k !== kind ? ground : on;
  }

  const hold = (i, on) => view.cells[i]?.stand.parentNode.classList.toggle('tw-held', on);

  stage.addEventListener('pointerdown', (event) => {
    if ((event.button !== 0 && event.button !== 2) || stroke) return; // a second finger is not a second stroke
    stage.focus({ preventScroll: true });
    byKeys = false;
    const away = event.button === 2 || event.ctrlKey || kind === 'away';
    const i = away ? pieceAt(event) : cellAt(event);
    stroke = { id: event.pointerId, was: [], away, start: i, last: i, waiting: false, timer: 0 };
    stage.setPointerCapture(event.pointerId);
    if (i >= 0) {
      cursor = i;
      if (away || !cellsNow()[i]) act(i, away);
      else {
        // On a piece: a press builds it up when released, a long press puts it away, a drag starts from it.
        stroke.waiting = true;
        hold(i, true);
        if (event.pointerType !== 'mouse') {
          stroke.timer = setTimeout(() => {
            hold(i, false);
            stroke.waiting = false;
            stroke.start = -1;
            act(i, true);
          }, LONG_PRESS);
        }
      }
    }
    spots();
  });

  stage.addEventListener('pointermove', (event) => {
    if (!stroke) {
      if (event.pointerType === 'touch') return;
      const i = cellAt(event), ground = view.point(event);
      if (i === hover && ground === behind && !byKeys) return;
      hover = i;
      behind = ground;
      byKeys = false;
      spots();
      return;
    }
    if (event.pointerId !== stroke.id || stroke.start < 0) return;
    const i = view.point(event);
    if (i < 0 || i === stroke.last) return;
    if (stroke.waiting) {
      if (pieceAt(event) === stroke.start) return; // still on the same tall piece, only higher up
      stroke.waiting = false;
      clearTimeout(stroke.timer);
      hold(stroke.start, false);
    }
    // A fast hand skips squares: fill in the line. Placing goes on empty squares only.
    const x0 = stroke.last % w, y0 = (stroke.last - x0) / w, x1 = i % w, y1 = (i - x1) / w;
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    stroke.last = i;
    for (let s = 1; s <= steps; s++) {
      const j = Math.round(y0 + ((y1 - y0) * s) / steps) * w + Math.round(x0 + ((x1 - x0) * s) / steps);
      if (stroke.away === !!cellsNow()[j]) act(j, stroke.away);
    }
  });

  function finish(event, done) {
    if (event.pointerId !== stroke?.id) return;
    clearTimeout(stroke.timer);
    hold(stroke.start, false);
    if (done && stroke.waiting) act(stroke.start, false);
    keep();
    spots();
  }
  stage.addEventListener('pointerup', (event) => finish(event, true));
  stage.addEventListener('pointercancel', (event) => finish(event, false));
  stage.addEventListener('pointerleave', () => {
    if (stroke) return;
    hover = behind = -1;
    spots();
  });
  stage.addEventListener('contextmenu', (event) => event.preventDefault());

  // ---------------------------------------------------------------- keys, only while the sheet has the focus

  /** For a screen reader: where you are, what stands there and how it answers its neighbours. */
  function say(i) {
    const x = i % w, v = view.views[i];
    const words = v
      ? [PIECE_NAMES[v.k], v.n > 1 && `${v.n} floors`, ...v.tags.map((t) => REACTION_NAMES[t])].filter(Boolean)
      : ['Nothing here'];
    fill(said, [`Row ${(i - x) / w + 1}, column ${x + 1}`, ...words].map((word) => [h('span', {}, word), h('span', {}, '. ')]));
  }

  stage.addEventListener('keydown', (event) => {
    const { key } = event;
    if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (ARROWS[key]) {
      event.preventDefault();
      if (byKeys) {
        const [dx, dy] = ARROWS[key], x = cursor % w, y = (cursor - x) / w;
        cursor = Math.min(rows - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx));
      }
      byKeys = true; // the first arrow only shows where you are
      spots();
      say(cursor);
    } else if (['Enter', ' ', 'Delete', 'Backspace'].includes(key)) {
      event.preventDefault();
      if (event.repeat || stroke) return;
      byKeys = true;
      stroke = { was: [] };
      act(cursor, kind === 'away' || key === 'Delete' || key === 'Backspace');
      keep();
      spots();
      say(cursor);
    } else if (/^[1-9]$/.test(key)) {
      trayBox.querySelectorAll('button')[key - 1]?.click();
    }
  });

  // ---------------------------------------------------------------- the tray

  let shown = '';

  /** Only what you have: the free pieces, and the landmarks you earned at least once. No empty slots to fill. */
  function drawTray() {
    const left = tray(town);
    const landmarks = Object.keys(LANDMARKS).filter((a) => town.earned.some((p) => p.kind === a)).map((a) => LANDMARKS[a]);
    const key = JSON.stringify([kind, landmarks.map((k) => [k, left[k].length])]);
    if (key === shown) return;
    shown = key;
    const focused = document.activeElement?.closest?.('.town-tool')?.dataset.kind;
    const tool = (k, name, art, count = null) => h(
      'button',
      { type: 'button', class: `town-tool${count === 0 ? ' none' : ''}`, 'data-kind': k, title: name, 'aria-label': name, 'aria-pressed': String(kind === k), onclick: () => choose(k) },
      art,
      count ? h('span', { class: 'town-count' }, count) : null,
    );
    fill(
      trayBox,
      h('span', { class: 'town-tools' }, FREE.map((k) => tool(k, PIECE_NAMES[k], drawPiece(k)))),
      landmarks.length ? h('span', { class: 'town-tools' }, landmarks.map((k) => tool(k, PIECE_NAMES[k], drawPiece(k), left[k].length))) : null,
      h('span', { class: 'town-tools' }, tool('away', 'Put away', icon('eraser'))),
    );
    if (focused) trayBox.querySelector(`[data-kind="${focused}"]`)?.focus({ preventScroll: true });
  }

  function choose(next) {
    kind = next;
    sound('tap');
    drawTray();
    spots();
  }

  // ---------------------------------------------------------------- night

  function setNight(on, slowly) {
    view.setNight(on, slowly, (n) => sound('light', n));
    nightBtn.setAttribute('aria-pressed', String(on));
    nightBtn.replaceChildren(icon(on ? 'sun' : 'moon'));
  }

  // Pieces that took a while to come. During a press, the next save brings them.
  late = (more) => {
    if (saving || stroke || !win.isOpen()) return;
    town = { ...town, earned: more.earned };
    drawTray();
  };

  setNight(nightNow(), false);
  drawTray();
  spots();
  greet();
  stage.focus({ preventScroll: true });
  return win;
}
