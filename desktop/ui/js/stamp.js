// "Stamp it yourself": the window where you press a rubber stamp onto the ticket you've just done.
// Hold for more ink, let go and it lands; rate it with a conductor's punch; the ticket then flies
// into the book. A plain click, the button and the keyboard all do the same thing.
//
// Everything that follows the hand (stamp, shadows, ticket, desk) moves in one animation loop, with
// transforms only; the loop stops as soon as nothing moves. Positions are fractions of the photo,
// like the saved imprint, so zoom and window size never matter.

import { btn, categoryIcon, errText, h, icon, reducedMotion, toast, wait } from './dom.js';
import { locale, t } from './i18n.js';
import { DEFAULT_IMPRINT, cleanImprint, countStamp, imprintMark, quickStamp, setQuickStamp, stampCount } from './imprint.js';
import { photo } from './photos.js';
import { setSound, sound, soundChosen } from './play/sound.js';
import { PIECE_EARNED } from './town/names.js';
import { LANDMARKS } from './town/rules.js';
import { drawPiece } from './town/sheet.js';

const HOLD_MS = 600; // to a fully inked stamp
const SLAM_MS = 110;
const HIT_STOP_MS = 50; // everything freezes on impact: that is what makes it feel heavy
const LIFT_MS = 420;
const NEWS_MS = 1200; // all the second stamps together
const OFFER_QUICK_AFTER = 3;
// The stamp's centre stays this far from the photo's edges, so the whole word is always on it.
const BOUNDS = { x: [0.27, 0.73], y: [0.24, 0.76] };

const clamp = (v, [min, max]) => Math.min(max, Math.max(min, v));
const lerp = (a, b, k) => a + (b - a) * k;

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children.flat());
  return el;
}

const gradient = (id, across, stops) =>
  s('linearGradient', { id, x1: 0, y1: 0, x2: across ? 1 : 0, y2: across ? 0 : 1 }, stops.map(([offset, color]) => s('stop', { offset, 'stop-color': color })));

/**
 * The stamp, seen from above and in front: a turned beech handle, a brass collar, a navy block. The
 * paper label on the block fills with ink while you hold. Its rubber meets the paper at (130, 182).
 */
function stampArt(level) {
  return s(
    'svg',
    { class: 'stp-stamp', viewBox: '0 0 260 216' },
    s(
      'defs',
      {},
      gradient('stp-wood', true, [[0, '#8a5526'], [0.2, '#d99a55'], [0.38, '#f3c98d'], [0.62, '#c98743'], [1, '#6b3d18']]),
      gradient('stp-brass', true, [[0, '#7d5a1c'], [0.3, '#f6dc94'], [0.55, '#c79a3f'], [1, '#6a4a14']]),
      gradient('stp-top', false, [[0, '#1d2f60'], [1, '#31498a']]),
      gradient('stp-front', false, [[0, '#1b2c5b'], [1, '#0b1631']]),
    ),
    // The rubber, dark with ink, then the block: its top, the lit edge, its front.
    s('path', { d: 'M22 200 H238 L235 212 Q234 214 230 214 H30 Q26 214 25 212 Z', fill: '#2a1553' }),
    s('path', { d: 'M22 202 H238', stroke: '#7b5cc0', 'stroke-width': 1.5, opacity: 0.7 }),
    s('path', { d: 'M42 116 H218 Q224 116 227 121 L245 154 H15 L33 121 Q36 116 42 116 Z', fill: 'url(#stp-top)' }),
    s('rect', { x: 14, y: 152, width: 232, height: 51, rx: 7, fill: 'url(#stp-front)' }),
    s('path', { d: 'M20 154.5 H240', stroke: '#8fa3dc', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.75 }),
    // The handle's own shadow on the block.
    s('ellipse', { cx: 142, cy: 140, rx: 56, ry: 11, fill: '#060c1d', opacity: 0.45 }),
    s(
      'g',
      { transform: 'translate(13 15) scale(.9)' },
      s('ellipse', { cx: 130, cy: 134, rx: 37, ry: 11, fill: '#5d4212' }),
      s('path', { d: 'M93 126 V134 A37 11 0 0 0 167 134 V126 Z', fill: 'url(#stp-brass)' }),
      s('ellipse', { cx: 130, cy: 126, rx: 37, ry: 10.5, fill: '#f3d88f' }),
      s('path', {
        d: 'M104 125 C108 110 94 100 84 82 C66 46 88 4 130 4 C172 4 194 46 176 82 C166 100 152 110 156 125 A26 7 0 0 1 104 125 Z',
        fill: 'url(#stp-wood)',
      }),
      // Turned grooves, the grain, and the light on the varnish.
      s('path', { d: 'M86 85 Q130 101 174 85', fill: 'none', stroke: '#5c3413', 'stroke-width': 2.5, opacity: 0.55 }),
      s('path', { d: 'M88 89 Q130 105 172 89', fill: 'none', stroke: '#ffe2b3', 'stroke-width': 1.2, opacity: 0.6 }),
      s('path', { d: 'M150 12 C168 30 172 52 162 80 M140 8 C154 30 158 56 151 84 M98 24 C90 42 92 60 100 80', fill: 'none', stroke: '#7a4a20', 'stroke-width': 1.2, opacity: 0.28 }),
      s('ellipse', { cx: 111, cy: 34, rx: 11, ry: 20, fill: '#fff4dc', opacity: 0.62, transform: 'rotate(24 111 34)' }),
      s('ellipse', { cx: 104, cy: 64, rx: 3.5, ry: 8, fill: '#fff4dc', opacity: 0.4, transform: 'rotate(-12 104 64)' }),
    ),
    // The label, and the ink rising behind its word.
    s('rect', { x: 40, y: 162, width: 180, height: 31, rx: 3, fill: '#f4effb' }),
    level,
    s('text', { x: 130, y: 185.5, 'text-anchor': 'middle', class: 'stp-label', fill: '#3a2170' }, t('Stamped')),
  );
}

function ticketDate(ts) {
  const d = new Date((ts || Date.now() / 1000) * 1000);
  const day = d.toLocaleDateString(locale(), { day: '2-digit', month: 'short' }).toUpperCase();
  return `${day} · ${d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}`;
}

/** What the news says, one short line per stamp. */
function newsLines(news) {
  return [
    ...(news?.badges ?? []).map((b) => ({ icon: b.icon, text: `Badge: ${b.title}` })),
    ...(news?.sets ?? []).map((x) => ({ icon: categoryIcon(x.category), text: `Full set: ${x.label}` })),
    news?.challenge ? { icon: 'calendar-check', text: 'Challenge done' } : null,
  ].filter(Boolean);
}

let current = null; // one window at a time: a second call gets the first one's answer

/**
 * Opens the stamping window. `commit(imprint)` saves the stamp and returns the news; `rate(1 | -1 |
 * null)` saves the answer to "How was it?"; `flyTo()` is where the ticket goes at the end. `next` (a promise) may
 * bring one last step: a function that makes it, `(done) => element`, or null. Resolves once the window is closed,
 * with `{ stamped, rating, asked }`; `asked`: the last step was shown.
 */
export function openStamp(options) {
  current ??= run(options, () => (current = null));
  return current;
}

function run({ pick, commit, rate, flyTo, next = null }, onClosed) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const still = reducedMotion;

    // ---------------------------------------------------------------- the window

    const level = s('rect', { class: 'stp-level', x: 40, y: 162, width: 180, height: 31, rx: 3, fill: '#b59ce6' });
    const carrier = h('div', { class: 'stp-carrier' }, stampArt(level));
    const farShadow = h('div', { class: 'stp-carrier' }, h('div', { class: 'stp-shadow far' }));
    const nearShadow = h('div', { class: 'stp-carrier' }, h('div', { class: 'stp-shadow near' }));
    const marks = h('div', { class: 'stp-marks' });
    const photoBox = h('div', { class: 'stp-photo' }, h('div', { class: 'stp-picture' }, photo(pick)), marks, h('div', { class: 'stp-tool', 'aria-hidden': 'true' }, farShadow, nearShadow, carrier));
    const closeBtn = h('button', { type: 'button', class: 'quiz-close stp-close', 'aria-label': 'Close', onclick: () => leave() }, icon('x'));
    const face = h(
      'div',
      { class: 'stp-face' },
      h(
        'div',
        { class: 'stp-head' },
        h('span', { class: 'stp-admit' }, icon(categoryIcon(pick.category)), h('span', {}, 'Admit one')),
        h('span', { class: 'figures' }, ticketDate(pick.ts)),
        closeBtn,
      ),
      photoBox,
      h('p', { class: 'stp-title', translate: 'no' }, pick.title),
    );

    const error = h('p', { class: 'stp-error', role: 'alert' });
    const stampBtn = btn({ label: 'Stamp it', icon: 'stamp', kind: 'primary', onclick: () => strikeAt(rest) });
    const ask = h(
      'div',
      { class: 'stp-step stp-ask' },
      h('div', { class: 'stp-words' }, h('h2', {}, 'Stamp your ticket'), h('p', { class: 'stp-hint' }, 'Hold for more ink, then let go.'), error),
      stampBtn,
    );
    const choice = (label, value) => {
      const el = h('button', { type: 'button', class: 'stp-choice', 'aria-pressed': 'false', onclick: () => choose(value, el) }, h('span', { class: 'stp-hole', 'aria-hidden': 'true' }), h('span', {}, label));
      return el;
    };
    const loved = choice('Loved it', 1);
    const skip = h('button', { type: 'button', class: 'btn quiet stp-skip', onclick: () => choose(null) }, 'Skip');
    const earned = h('p', { class: 'stp-earned', role: 'status' });
    const question = h(
      'div',
      { class: 'stp-step stp-question', role: 'group', 'aria-labelledby': 'stp-how', hidden: true },
      h('h2', { id: 'stp-how' }, 'How was it?'),
      skip,
      h('div', { class: 'stp-choices' }, loved, choice('Not for me', -1)),
      earned,
    );
    const newsBox = h('div', { class: 'stp-news', 'aria-hidden': 'true' });
    const stub = h('div', { class: 'stp-stub' }, ask, question, newsBox);
    const ticket = h('article', { class: 'stp-ticket' }, face, stub);
    const extras = h('div', { class: 'stp-extras' });
    const desk = h('div', { class: 'stp-desk' }, ticket, extras);
    const live = h('div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
    const dialog = h('section', { class: 'stp-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Stamp your ticket', tabindex: '-1' }, desk, live);
    const backdrop = h('div', { class: 'stp-backdrop' }, dialog);

    // ---------------------------------------------------------------- state

    // enter > ready <> hold > windup > slam > stop > lift > settle > rating > punch > news > next > fly > closed
    let phase = 'enter';
    let since = 0; // when the phase began
    let attempt = 0; // a failed save starts a new one; late callbacks of the old one are ignored
    let saved = null; // the save under way: resolves to { news } or { error }, never rejects
    let rated = false;
    let asked = false; // the last step was shown
    let rating = null;
    let mark = null;
    let release = null; // ends the current pause early
    let byHand = true;

    let rest = { ...DEFAULT_IMPRINT }; // where the button and Enter stamp; the arrows move it
    let aim = { ...rest }; // where the stamp is heading
    let pointer = null; // { x, y } on screen, while over the ticket
    let captured = null; // the pointer holding the stamp
    let off = false; // held, but dragged off the ticket: letting go there stamps nothing
    let from = null; // the stamp's pose when the slam began
    let final = null; // the imprint being stamped

    const pose = { x: rest.x, y: rest.y - 0.5, tilt: 4, height: 2.6, ink: 0, opacity: 0 };
    const speed = { x: 0, y: 0, height: 0 };
    const squash = { v: 0, speed: 0 };
    const jolt = { v: 0, speed: 0 };

    const go = (name) => {
      phase = name;
      since = performance.now();
      dialog.dataset.phase = name;
    };
    const busy = () => ['enter', 'windup', 'slam', 'stop', 'lift', 'settle', 'punch', 'news', 'fly'].includes(phase);
    const landed = () => Boolean(saved);

    /** A pause that a click or a key can cut short. */
    const beat = (ms) =>
      new Promise((done) => {
        const timer = setTimeout(done, ms);
        release = () => {
          clearTimeout(timer);
          done();
        };
      });

    // ---------------------------------------------------------------- the loop

    let frame = 0;
    let last = 0;
    const wake = () => {
      if (frame || phase === 'closed') return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    /** A damped spring, in small steps so a slow frame can't make it explode. */
    function spring(body, key, speeds, speedKey, target, stiffness, damping, dt) {
      for (let left = dt; left > 0; left -= 0.004) {
        const step = Math.min(left, 0.004);
        speeds[speedKey] += (-stiffness * (body[key] - target) - damping * speeds[speedKey]) * step;
        body[key] += speeds[speedKey] * step;
      }
    }

    /** The pointer's place as a fraction of the photo, kept where the whole word fits. */
    function followPointer() {
      if (!pointer) return;
      const r = photoBox.getBoundingClientRect();
      aim.x = clamp((pointer.x - r.left) / r.width, BOUNDS.x);
      aim.y = clamp((pointer.y - r.top) / r.height, BOUNDS.y);
    }

    function tick(now) {
      frame = 0;
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000));
      last = now;
      const age = now - since;
      let moving = false;

      if (phase === 'enter' || phase === 'ready' || phase === 'hold') {
        followPointer();
        const holding = phase === 'hold' && !off;
        pose.ink = holding ? Math.min(1, age / HOLD_MS) : 0;
        const height = holding ? 0.5 - 0.22 * pose.ink : 1;
        if (still()) {
          Object.assign(pose, { x: aim.x, y: aim.y, height, opacity: 1, tilt: aimTilt(0) });
        } else {
          spring(pose, 'x', speed, 'x', aim.x, 420, 30, dt);
          spring(pose, 'y', speed, 'y', aim.y, 420, 30, dt);
          spring(pose, 'height', speed, 'height', height, 260, 27, dt);
          pose.tilt = lerp(pose.tilt, aimTilt(speed.x), 1 - Math.exp(-dt * 13));
          pose.opacity = Math.min(1, pose.opacity + dt * 8);
        }
        moving =
          (holding && pose.ink < 1) ||
          pose.opacity < 1 ||
          Math.hypot(speed.x, speed.y, speed.height) > 0.004 ||
          Math.hypot(aim.x - pose.x, aim.y - pose.y, height - pose.height) > 0.001 ||
          Math.abs(aimTilt(speed.x) - pose.tilt) > 0.05;
      } else if (phase === 'windup') {
        // The button, Enter and the quick stamp: the stamp goes to its place and gathers itself.
        const k = Math.min(1, age / 170);
        const e = k * (2 - k);
        Object.assign(pose, { x: lerp(from.x, final.x, e), y: lerp(from.y, final.y, e), tilt: lerp(from.tilt, final.tilt, e), height: lerp(from.height, 1.25, e), ink: final.ink * e, opacity: 1 });
        if (k === 1) slam();
        moving = true;
      } else if (phase === 'slam') {
        const k = Math.min(1, age / SLAM_MS);
        const aside = k * (2 - k);
        Object.assign(pose, { x: lerp(from.x, final.x, aside), y: lerp(from.y, final.y, aside), tilt: lerp(from.tilt, final.tilt, aside), height: from.height * (1 - k ** 2.6) });
        if (k === 1) impact();
        moving = true;
      } else if (phase === 'stop') {
        if (age >= HIT_STOP_MS) go('lift');
        moving = true;
      } else if (phase === 'lift') {
        // The rubber sticks to the wet ink for an instant, then the stamp leaves upwards.
        const k = Math.min(1, age / LIFT_MS);
        const e = k ** 2.2;
        Object.assign(pose, { x: final.x + 0.1 * e, y: final.y - 0.1 * e, tilt: final.tilt + 13 * e, height: 3.1 * e, ink: 0, opacity: 1 - Math.max(0, (k - 0.5) / 0.5) });
        if (k === 1) go('settle');
        moving = true;
      }

      if (phase !== 'stop') {
        spring(squash, 'v', squash, 'speed', 0, 900, 24, dt);
        spring(jolt, 'v', jolt, 'speed', 0, 1500, 34, dt);
        for (const body of [squash, jolt]) {
          if (Math.abs(body.v) + Math.abs(body.speed) / 40 > 0.004) moving = true;
          else body.v = body.speed = 0;
        }
      }
      draw();
      if (moving) wake();
    }

    /** A hand leans the stamp: a little by where it reaches, more by how fast it moves. */
    function aimTilt(vx) {
      if (!pointer) return rest.tilt;
      return clamp(-7 + (aim.x - 0.5) * 26 + clamp(vx * 9, [-13, 13]), [-24, 24]);
    }

    function draw() {
      const { x, y, tilt, height, ink, opacity } = pose;
      const at = (dx, dy) => `translate(${((x + dx) * 100).toFixed(2)}%, ${((y + dy) * 100).toFixed(2)}%) rotate(${tilt.toFixed(2)}deg)`;
      carrier.style.transform = `${at(0, -0.14 * height)} scale(${(1 + 0.07 * height).toFixed(4)})`;
      carrier.style.opacity = opacity.toFixed(3);
      // Low: a tight dark shadow right under it. High: a wide soft one, further down the ticket.
      const high = Math.min(1, height);
      farShadow.style.transform = `${at(0.035 * height, 0.09 * height)} scale(${(1 + 0.12 * height).toFixed(4)})`;
      farShadow.style.opacity = (opacity * (0.75 - 0.2 * high) * Math.max(0, 1 - Math.max(0, height - 1) / 2.2)).toFixed(3);
      nearShadow.style.transform = `${at(0.012 * height, 0.03 + 0.04 * height)} scale(${(1 + 0.05 * height).toFixed(4)})`;
      nearShadow.style.opacity = (opacity * Math.max(0, 1 - height * 1.15)).toFixed(3);
      level.style.transform = `scaleX(${ink.toFixed(3)})`;
      const lean = final ? (final.x - 0.5) * 1.6 * squash.v : 0;
      ticket.style.transform = squash.v ? `rotate(${lean.toFixed(3)}deg) scale(${(1 + 0.014 * squash.v).toFixed(4)}, ${(1 - 0.026 * squash.v).toFixed(4)})` : '';
      desk.style.transform = jolt.v ? `translateY(${(3 * jolt.v).toFixed(2)}px)` : '';
    }

    // ---------------------------------------------------------------- stamping

    /** Stamps at a chosen place, without a hand on it: the button, Enter, the quick stamp. */
    function strikeAt(imprint) {
      if (phase !== 'ready' && phase !== 'enter') return;
      final = cleanImprint(imprint);
      pointer = null;
      error.textContent = '';
      if (still()) return impact();
      from = { ...pose };
      sound('press');
      go('windup');
      wake();
    }

    function slam() {
      from = { ...pose };
      go('slam');
      wake();
    }

    function impact() {
      const mine = ++attempt;
      Object.assign(pose, { x: final.x, y: final.y, tilt: final.tilt, height: 0, opacity: 1 });
      mark = imprintMark(final);
      if (!still()) mark.classList.add('wet');
      marks.replaceChildren(mark);
      sound('stamp');
      navigator.vibrate?.(18);
      live.replaceChildren(h('p', {}, 'Stamped'));
      // Saved while the stamp is still down: the animation never waits for it.
      saved = Promise.resolve()
        .then(() => commit({ ...final }))
        .then((news) => ({ news }), (e) => ({ error: e ?? 'Something went wrong' }));
      saved.then((result) => {
        if (attempt !== mine || phase === 'closed') return;
        if (result.error) return failed(result.error);
        const kind = LANDMARKS[result.news?.piece];
        if (kind) earned.replaceChildren(drawPiece(kind), h('span', {}, PIECE_EARNED[kind]));
        if (byHand) {
          countStamp();
          showExtras();
        }
      });
      if (still()) {
        pose.opacity = 0;
        draw();
        go('settle');
      } else {
        squash.v = jolt.v = 1;
        squash.speed = jolt.speed = 0;
        go('stop');
        draw();
        wake();
      }
      afterwards(mine);
    }

    async function afterwards(mine) {
      if (!still()) await beat(HIT_STOP_MS + LIFT_MS + 260);
      if (attempt !== mine || phase === 'closed') return;
      settle();
      ask.hidden = true;
      question.hidden = false;
      go('rating');
      loved.focus();
    }

    /** Puts the stamp away at once: the end of the animation, or a click that cut it short. */
    function settle() {
      Object.assign(pose, { opacity: 0, height: 3, ink: 0 });
      draw();
    }

    /** Not saved: the mark comes off and the stamp is back in your hand. */
    function failed(e) {
      attempt++;
      saved = null;
      rating = null;
      release?.();
      const old = mark;
      mark = null;
      if (still()) old?.remove();
      else old?.animate([{ opacity: 1 }, { opacity: 0, translate: '0 -14px' }], { duration: 260, easing: 'ease-in', fill: 'forwards' }).finished.then(() => old.remove(), () => {});
      for (const el of question.querySelectorAll('.stp-choice')) {
        el.setAttribute('aria-pressed', 'false');
        el.classList.remove('punched');
      }
      live.replaceChildren();
      question.hidden = true;
      ask.hidden = false;
      error.replaceChildren(icon('triangle-alert'), h('span', {}, errText(e)));
      byHand = true;
      aim = { ...rest };
      speed.x = speed.y = speed.height = 0;
      go('ready');
      wake();
      stampBtn.focus();
    }

    // ---------------------------------------------------------------- the hand

    function onDown(e) {
      if (phase !== 'ready' || captured != null || !e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
      captured = e.pointerId;
      off = false;
      try {
        face.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone: its "up" or "cancel" follows.
      }
      pointer = { x: e.clientX, y: e.clientY };
      error.textContent = '';
      sound('press');
      go('hold');
      wake();
    }

    const beside = (e) => {
      const r = face.getBoundingClientRect();
      return e.clientX < r.left - 24 || e.clientX > r.right + 24 || e.clientY < r.top - 24 || e.clientY > r.bottom + 24;
    };

    function onMove(e) {
      if (captured != null ? e.pointerId !== captured : phase !== 'ready' || e.pointerType === 'touch') return;
      pointer = { x: e.clientX, y: e.clientY };
      if (captured != null) {
        const was = off;
        off = beside(e);
        if (was && !off) since = performance.now(); // back on the ticket: the ink starts again
      }
      wake();
    }

    function onUp(e) {
      if (e.pointerId !== captured) return;
      captured = null;
      if (phase !== 'hold') return;
      if (e.type === 'pointercancel' || beside(e)) {
        // Let go beside the ticket, or the touch became a scroll: nothing is stamped.
        off = false;
        pointer = null;
        aim = { ...rest };
        go('ready');
        return wake();
      }
      pointer = { x: e.clientX, y: e.clientY };
      followPointer();
      // Even a plain click leaves a good mark, only a drier one.
      const ink = 0.45 + 0.55 * Math.min(1, (performance.now() - since) / HOLD_MS);
      final = cleanImprint({ x: aim.x, y: aim.y, tilt: still() ? aimTilt(0) : pose.tilt, ink });
      pointer = null;
      if (still()) return impact();
      slam();
    }

    function onLeave() {
      if (captured != null || phase !== 'ready') return;
      pointer = null;
      aim = { ...rest };
      wake();
    }

    // ---------------------------------------------------------------- rating, news, and away

    async function choose(value, el = null) {
      if (phase !== 'rating') return;
      const mine = attempt;
      rating = value;
      go('punch');
      if (el) {
        sound('punch');
        el.setAttribute('aria-pressed', 'true');
        el.classList.add('punched');
        dropDot(el.querySelector('.stp-hole'));
        if (!still()) {
          jolt.v = 0.5;
          wake();
        }
        await beat(still() ? 250 : 460);
      } else sound('tap');
      const result = await saved;
      if (attempt !== mine || phase === 'closed' || result?.error) return;
      tellRating();
      await showNews(result.news);
      if (phase === 'closed') return;
      await lastStep();
      if (phase === 'closed') return;
      await fly();
      if (phase !== 'closed') end({ stamped: true, rating, asked });
    }

    /** The step `next` brings, if it is ready: a slow network never holds the ticket back. */
    async function lastStep() {
      const make = await Promise.race([Promise.resolve(next).catch(() => null), new Promise((late) => setTimeout(late, 400, null))]);
      if (!make || phase === 'closed') return;
      asked = true;
      question.hidden = true;
      newsBox.replaceChildren();
      await new Promise((done) => {
        const step = make(done);
        step.classList.add('stp-step', 'stp-next');
        stub.append(step);
        go('next');
        // On a phone, the keyboard would cover the ticket before you decide.
        step.querySelector(matchMedia('(pointer: coarse)').matches ? 'button' : 'textarea, button')?.focus();
      });
    }

    function tellRating() {
      if (rated) return;
      rated = true;
      Promise.resolve()
        .then(() => rate(rating))
        .catch(() => {}); // it shows its own errors
    }

    /** The little disc of paper the punch cuts out. */
    function dropDot(hole) {
      if (still()) return;
      const dot = h('span', { class: 'stp-dot', 'aria-hidden': 'true' });
      hole.append(dot);
      dot.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg)', easing: 'cubic-bezier(.3, 0, .8, .6)' },
          { transform: 'translate(7px, 46px) rotateX(200deg) rotate(60deg)', offset: 0.45, easing: 'linear' },
          { transform: 'translate(-5px, 130px) rotateX(430deg) rotate(150deg)', opacity: 1, offset: 0.8 },
          { transform: 'translate(2px, 190px) rotateX(620deg) rotate(210deg)', opacity: 0 },
        ],
        { duration: 820 },
      ).finished.then(() => dot.remove(), () => {});
    }

    async function showNews(news) {
      const lines = newsLines(news);
      if (!lines.length) return;
      go('news');
      live.replaceChildren(...lines.map((l) => h('p', {}, l.text)));
      const gap = Math.min(230, 520 / lines.length);
      for (const [i, line] of lines.entries()) {
        newsBox.append(h('span', { class: 'stp-second', vars: { '--lean': `${[-3, 2.5, -1.5, 3][i % 4]}deg` } }, icon(line.icon), h('span', {}, line.text)));
        sound('stamp');
        if (still()) continue;
        jolt.v = 0.6;
        wake();
        await beat(gap);
        if (phase === 'closed') return;
      }
      await beat(still() ? NEWS_MS : NEWS_MS - gap * lines.length);
    }

    /** Into the book: the ticket shrinks towards `flyTo()`, or just fades if that isn't on screen. */
    async function fly() {
      go('fly');
      if (still()) return;
      sound('paper');
      const target = landing(flyTo?.());
      backdrop.classList.add('leaving');
      const options = { duration: target ? 520 : 240, fill: 'forwards' };
      let flight;
      if (target) {
        const a = ticket.getBoundingClientRect();
        const zoom = Number(document.documentElement.style.zoom) || 1;
        const dx = (target.left + target.width / 2 - (a.left + a.width / 2)) / zoom;
        const dy = (target.top + target.height / 2 - (a.top + a.height / 2)) / zoom;
        const size = Math.max(0.04, Math.min(0.22, Math.max(target.height, 28) / a.height));
        flight = ticket.animate(
          [
            { transform: 'none', easing: 'cubic-bezier(.3, 0, .6, 1)' },
            { transform: `translate(${dx * 0.12}px, ${dy * 0.12 - 18}px) rotate(-3deg) scale(.82)`, offset: 0.3, easing: 'cubic-bezier(.5, 0, .7, 1)' },
            { transform: `translate(${dx}px, ${dy}px) rotate(5deg) scale(${size})`, opacity: 1, offset: 0.92 },
            { transform: `translate(${dx}px, ${dy}px) rotate(5deg) scale(${size * 0.7})`, opacity: 0 },
          ],
          options,
        );
      } else {
        flight = ticket.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-16px) scale(.97)' }], options);
      }
      await beat(options.duration);
      flight.cancel();
    }

    function landing(el) {
      if (!el?.isConnected) return null;
      const r = el.getBoundingClientRect();
      const seen = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
      return seen && getComputedStyle(el).visibility !== 'hidden' ? r : null;
    }

    // ---------------------------------------------------------------- closing

    /** Escape or Close. Before the stamp lands: nothing happened. After: the stamp stays, unrated. */
    async function leave() {
      if (phase === 'closed') return;
      if (!landed()) return end({ stamped: false, rating: null });
      const pending = saved;
      remove();
      const result = await pending;
      if (result.error) {
        toast(errText(result.error), 'error');
        return resolve({ stamped: false, rating: null });
      }
      tellRating();
      resolve({ stamped: true, rating, asked });
    }

    function end(answer) {
      remove();
      resolve(answer);
    }

    function remove() {
      go('closed');
      onClosed();
      cancelAnimationFrame(frame);
      release?.();
      document.removeEventListener('keydown', onKey, true);
      for (const el of asleep) el.inert = false;
      backdrop.remove();
      if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
    }

    /** Any click or key ends the animation under way: nobody has to sit through it. */
    function hurry() {
      if (phase === 'windup' || phase === 'slam') impact();
      mark?.classList.remove('wet');
      squash.v = squash.speed = jolt.v = jolt.speed = 0;
      settle();
      release?.();
    }

    function onKey(e) {
      // The app behind keeps its own shortcuts to itself while this is open.
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        return leave();
      }
      if (e.key === 'Tab') return trap(e);
      const enter = e.key === 'Enter' || e.key === ' ';
      // Typing your sentence in the last step. The Enter that answered "How was it?", still held down, must not post it.
      if (e.target.closest?.('textarea')) return e.repeat && e.key === 'Enter' ? e.preventDefault() : undefined;
      // A key kept down must not go on and press the next button that gets the focus.
      if (e.repeat && enter) return e.preventDefault();
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      if (busy()) {
        e.preventDefault();
        return hurry();
      }
      if (phase !== 'ready') return;
      const step = { ArrowLeft: [-0.04, 0], ArrowRight: [0.04, 0], ArrowUp: [0, -0.06], ArrowDown: [0, 0.06] }[e.key];
      if (step) {
        e.preventDefault();
        rest = { ...rest, x: clamp(aim.x + step[0], BOUNDS.x), y: clamp(aim.y + step[1], BOUNDS.y) };
        pointer = null;
        aim = { ...rest };
        wake();
      } else if (enter && !e.target.closest?.('button, input, label')) {
        e.preventDefault();
        strikeAt(rest);
      }
    }

    function trap(e) {
      const stops = [...dialog.querySelectorAll('button, input, textarea')].filter((el) => !el.disabled && el.getClientRects().length);
      const first = stops[0];
      const end = stops[stops.length - 1];
      const here = document.activeElement;
      if (!stops.includes(here) || (e.shiftKey ? here === first : here === end)) {
        e.preventDefault();
        (e.shiftKey ? end : first)?.focus();
      }
    }

    // ---------------------------------------------------------------- the two quiet offers below

    function showExtras() {
      const rows = [];
      if (!soundChosen()) {
        const answer = (on) => {
          setSound(on);
          if (on) sound('tap');
          showExtras();
          (phase === 'rating' ? loved : stampBtn).focus({ preventScroll: true });
        };
        rows.push(
          h(
            'div',
            { class: 'stp-offer' },
            h('button', { type: 'button', class: 'stp-quiet strong', onclick: () => answer(true) }, icon('volume-2'), h('span', {}, 'Turn sound on')),
            h('button', { type: 'button', class: 'stp-quiet', onclick: () => answer(false) }, 'No thanks'),
          ),
        );
      }
      if (quickStamp() || stampCount() >= OFFER_QUICK_AFTER) {
        const box = h('input', { type: 'checkbox', checked: quickStamp(), onchange: () => setQuickStamp(box.checked) });
        rows.push(h('label', { class: 'stp-offer stp-quick' }, box, h('span', {}, 'Quick stamp next time')));
      }
      extras.replaceChildren(...rows);
    }

    // ---------------------------------------------------------------- start

    face.addEventListener('pointerdown', onDown);
    face.addEventListener('pointermove', onMove);
    face.addEventListener('pointerup', onUp);
    face.addEventListener('pointercancel', onUp);
    face.addEventListener('lostpointercapture', (e) => e.pointerId === captured && onUp(new PointerEvent('pointercancel', { pointerId: e.pointerId })));
    face.addEventListener('pointerleave', onLeave);
    face.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press on a phone
    backdrop.addEventListener('pointerdown', () => busy() && hurry(), true);
    document.addEventListener('keydown', onKey, true);

    // The messages stay readable (and their "Undo" usable); everything else behind is asleep.
    const asleep = [...document.body.children].filter((el) => el.id !== 'toasts' && !el.inert && el.tagName !== 'SCRIPT');
    for (const el of asleep) el.inert = true;

    showExtras();
    document.body.append(backdrop);
    go('ready');
    draw();
    wake();
    sound('paper');
    stampBtn.focus({ preventScroll: true });

    if (quickStamp()) {
      byHand = false;
      go('enter');
      beat(still() ? 0 : 380).then(() => {
        if (phase === 'enter') strikeAt(DEFAULT_IMPRINT);
      });
    }
  });
}
