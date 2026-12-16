// The mark your own stamp leaves on a ticket: where you pressed, the tilt and how much ink. The same
// four numbers draw the same mark in the stamping window and in the ticket book.

import { h } from './dom.js';

const QUICK_KEY = 'freetime.stamp.quick';
const COUNT_KEY = 'freetime.stamp.count';

/** Where "stamp it for me" lands: straight enough, a little off centre, well inked. */
export const DEFAULT_IMPRINT = { x: 0.56, y: 0.52, tilt: -11, ink: 0.85 };

const within = (v, min, max, fallback) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

/**
 * A safe imprint: x and y are fractions of the ticket's photo (the mark's centre), tilt is in
 * degrees, ink goes from 0 (dry) to 1 (soaked). The core applies the same limits.
 */
export function cleanImprint(i) {
  return {
    x: within(i?.x, 0.24, 0.76, DEFAULT_IMPRINT.x),
    y: within(i?.y, 0.24, 0.76, DEFAULT_IMPRINT.y),
    tilt: within(i?.tilt, -30, 30, DEFAULT_IMPRINT.tilt),
    ink: within(i?.ink, 0, 1, DEFAULT_IMPRINT.ink),
  };
}

/** The mark, to put inside a positioned box the size of the photo. Decorative: say it in text too. */
export function imprintMark(imprint, word = 'Stamped') {
  const { x, y, tilt, ink } = cleanImprint(imprint);
  return h(
    'span',
    { class: 'imprint', 'aria-hidden': 'true', vars: { '--x': `${x * 100}%`, '--y': `${y * 100}%`, '--tilt': `${tilt}deg`, '--ink': String(ink) } },
    h('span', { class: 'imprint-word' }, word),
  );
}

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept: asked again next time.
  }
}

/** "Quick stamp": the stamp lands by itself in a good spot. Kept on this device. */
export const quickStamp = () => read(QUICK_KEY) === '1';
export const setQuickStamp = (on) => write(QUICK_KEY, on ? '1' : '0');

/** Tickets stamped by hand on this device: "Quick stamp" is offered after a few. */
export const stampCount = () => Number(read(COUNT_KEY)) || 0;
export const countStamp = () => write(COUNT_KEY, String(stampCount() + 1));
