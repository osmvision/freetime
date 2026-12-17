// Draws a sheet of the paper town: the whole sheet once, then only what a press changed. The window (screen.js) and
// the still picture in its tab (tab.js) share it.

import { reducedMotion } from '../dom.js';
import { CH, CW, piece, tram } from './art.js';
import { E, N, S, W, create, look, press } from './rules.js';

const LEFT = 15, TOP = 78, BOTTOM = 17;
const LIGHTS = '.tw-w, .tw-bulb, .tw-glow, .tw-beam, .tw-sign';
const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const WALKERS_MAX = 12;

/** Where square `i` of a sheet `w` wide is drawn. */
export const spot = (i, w) => `translate(${(i % w) * CW} ${Math.floor(i / w) * CH})`;

/** True when the town is shown at night: in the dark theme, and in the evening by this device's clock. */
export function nightNow() {
  const hour = new Date().getHours();
  return document.documentElement.dataset.theme === 'dark' || hour >= 20 || hour < 7;
}

/** For the markup of art.js and of this file only: numbers and fixed class names, never a title. */
export const draw = (el, markup) => { el.innerHTML = markup; };

/** One piece standing alone, for the tray and the lists. */
export function drawPiece(kind) {
  const view = look(press(create(3, 3), 4, kind, 'x'))[4];
  if (kind === 'path') view.join = E | W | S;
  const { ground, stand } = piece(view);
  const el = document.createElement('span');
  el.className = 'town-piece town-art';
  el.setAttribute('aria-hidden', 'true');
  const box = kind === 'tree' ? '8 -6 84 84' : stand && kind !== 'field' ? '-6 -34 112 112' : '-6 -15 112 112';
  draw(el, `<svg viewBox="${box}">${ground}${stand}</svg>`);
  return el;
}

/** The squares of a ring road, in the order a tram goes round them. Null when the road has a fork on the way. */
function loopOf(views, w) {
  const ring = new Set(views.flatMap((v, i) => (v?.tags.includes('ring') ? [i] : [])));
  for (const start of ring) {
    const loop = [start];
    let from = -1, at = start;
    while (loop.length <= ring.size) {
      const x = at % w;
      const next = STEPS.map(([dx, dy]) => (x + dx < 0 || x + dx >= w ? -1 : at + dx + dy * w)).filter((j) => ring.has(j) && j !== from);
      if (next.length !== (from === -1 ? 2 : 1)) break;
      [from, at] = [at, next[0]];
      if (at === start) return loop;
      loop.push(at);
    }
  }
  return null;
}

/** Pairs of squares on streets with lamps, where somebody walks up and down. */
function strolls(views, w) {
  const out = [];
  views.forEach((v, i) => {
    if (out.length >= WALKERS_MAX || v?.k !== 'path' || !v.tags.includes('street') || v.tags.includes('ring') || (i * 5 + v.seed) % 3) return;
    if (i % w < w - 1 && views[i + 1]?.k === 'path') out.push([i, i + 1]);
    else if (views[i + w]?.k === 'path') out.push([i, i + w]);
  });
  return out;
}

/**
 * Puts a sheet in `stage` and returns what the window needs to change it square by square. `still`: a picture, where
 * nobody walks.
 */
export function mountSheet(stage, sheet, { still = false } = {}) {
  const { w, h } = sheet, width = w * CW, height = h * CH;
  let views = look(sheet);
  let night = false;
  let lighting = 0;
  const all = sheet.cells.map((_, i) => `<g transform="${spot(i, w)}" data-i="${i}"><g class="tw-pop"></g></g>`).join('');
  draw(stage, `<svg viewBox="0 0 ${width + LEFT * 2} ${height + TOP + BOTTOM}" aria-hidden="true">
    <g class="tw-scene"><g transform="translate(${LEFT} ${TOP})">
    <rect class="tw-lift" x="-6" y="0" width="${width + 18}" height="${height + 13}" rx="8"/>
    <rect class="tw-sheet" x="-9" y="-9" width="${width + 18}" height="${height + 18}" rx="5"/>
    <g class="tw-ground">${all}</g><g class="tw-shades">${all}</g><g class="tw-spots"></g><g class="tw-life"></g>
    <g class="tw-stand">${all}</g><g class="tw-over"></g></g></g></svg>`);
  const svg = stage.firstElementChild;
  const pops = (name) => [...svg.querySelector(`.tw-${name}`).children].map((g) => g.firstElementChild);
  const ground = pops('ground'), shade = pops('shades'), stand = pops('stand');
  const cells = sheet.cells.map((_, i) => ({
    ground: ground[i], shade: shade[i], stand: stand[i], timer: 0, drawn: { ground: '', shadow: '', stand: '' },
  }));
  const life = svg.querySelector('.tw-life');
  let living = '[null,[]]';

  /** Puts the latest look of a square on the sheet. Only the layers that changed are touched. */
  function paint(i) {
    const c = cells[i], next = piece(views[i]);
    clearTimeout(c.timer);
    c.timer = 0;
    if (next.ground !== c.drawn.ground) draw(c.ground, next.ground);
    if (next.shadow !== c.drawn.shadow) draw(c.shade, next.shadow);
    if (next.stand !== c.drawn.stand) draw(c.stand, next.stand);
    if (night) for (const part of [c.ground, c.stand]) for (const light of part.querySelectorAll(LIGHTS)) light.classList.add('on');
    c.drawn = next;
  }

  /** The tram and the people: worked out from the town, never saved. They stand still under reduced motion. */
  function animateLife() {
    const loop = loopOf(views, w), walks = strolls(views, w), key = JSON.stringify([loop, walks]);
    if (key === living) return;
    living = key;
    const moving = !still && !reducedMotion();
    const corner = (i) => [(i % w) * CW, Math.floor(i / w) * CH];
    const walker = (n) => `<g><path class="tw-coat tw-c${n % 3}" d="M0 0v-9"/><ellipse class="tw-k" cx="0" cy="-15" rx="3.2" ry="3.2"/></g>`;
    draw(life, (loop ? `<g><g>${tram(true)}</g><g>${tram(false)}</g></g>` : '') + walks.map((_, n) => walker(n)).join(''));
    const parts = [...life.children];
    if (loop) {
      const el = parts.shift(), [across, along] = el.children;
      const steps = [...loop, loop[0]].map(corner);
      const flat = steps.map(([, y], n) => y === (steps[n + 1] ?? steps[1])[1]);
      el.setAttribute('transform', spot(loop[0], w));
      (flat[0] ? along : across).style.opacity = 0;
      if (moving) {
        const timing = { duration: loop.length * 900, iterations: Infinity };
        el.animate(steps.map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)` })), timing);
        across.animate(flat.map((on) => ({ opacity: on ? 1 : 0, easing: 'step-end' })), timing);
        along.animate(flat.map((on) => ({ opacity: on ? 0 : 1, easing: 'step-end' })), timing);
      }
    }
    walks.forEach(([a, b], n) => {
      const el = parts[n], down = b - a === w, side = n % 2 ? 9 : -7;
      const at = (i) => { const [x, y] = corner(i); return [x + 50 + (down ? side : 0), y + 50 + (down ? 0 : side)]; };
      el.setAttribute('transform', `translate(${at(a).join(' ')})`);
      if (!moving) return;
      const [from, to] = [a, b].map((i) => `translate(${at(i)[0]}px, ${at(i)[1]}px)`);
      el.animate([{ transform: from }, { transform: to, offset: 0.45 }, { transform: to, offset: 0.55 }, { transform: from }],
        { duration: 7000 + n * 700, delay: -n * 1300, iterations: Infinity });
    });
  }

  /** `slowly`: the lights come on one by one, scattered, in the same order every time. `tick(n)`: a few of them. */
  function setNight(on, slowly = false, tick = null) {
    night = on;
    clearTimeout(lighting);
    stage.classList.toggle('night', on);
    stage.closest('.town-window')?.classList.toggle('night', on); // the desk around the sheet
    const lights = [...svg.querySelectorAll(LIGHTS)];
    if (!on || !slowly || reducedMotion()) {
      for (const l of lights) l.classList.toggle('on', on);
      return;
    }
    const order = lights.map((l, n) => [(n * 7919) % 1009, l]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
    const gap = Math.min(110, 2600 / Math.max(1, order.length)), start = performance.now() + 250;
    let n = 0, ticks = 0;
    const next = () => {
      const due = Math.min(order.length, Math.floor((performance.now() - start) / gap) + 1);
      if (n < due && ticks < 24) tick?.(ticks++);
      while (n < due) order[n++].classList.add('on');
      if (n < order.length) lighting = setTimeout(next, Math.max(gap, 90));
    };
    lighting = setTimeout(next, 250);
  }

  cells.forEach((_, i) => paint(i));
  animateLife();

  return {
    cells, paint, setNight, animateLife,
    scene: svg.querySelector('.tw-scene'), spots: svg.querySelector('.tw-spots'), over: svg.querySelector('.tw-over'),
    get views() { return views; },
    set views(next) { views = next; },
    get night() { return night; },
    /** The square under a pointer, on the ground; -1 outside the sheet. */
    point(event) {
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
      const x = Math.floor((p.x - LEFT) / CW), y = Math.floor((p.y - TOP) / CH);
      return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
    },
    stop() {
      clearTimeout(lighting);
      for (const c of cells) clearTimeout(c.timer);
    },
  };
}
