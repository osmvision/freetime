// Game and stamp sounds, made on the spot with Web Audio: no audio files to bundle or load. Off until the
// player switches them on, in a game window or at the first stamp; the choice is kept on this device.

const KEY = 'freetime.play.sound';
const PITCHES = [1, 1.09, 0.94, 1.14, 0.98, 0.89, 1.05, 1.19, 0.92, 1.02];
const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
let thuds = 0;
let ctx = null;

export function soundOn() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** True once the player has said yes or no: until then, the stamping window asks. */
export function soundChosen() {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true; // The answer could not be kept, so don't keep asking.
  }
}

export function setSound(on) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Not kept: the next game starts silent again.
  }
  if (on) audio(); // created inside the click, so the browser lets it play
}

function audio() {
  if (!ctx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

/** One note: a frequency (sliding to `to`), a shape, and a short envelope. */
function tone(a, { freq, to, type = 'sine', at = 0, dur = 0.08, gain = 0.12 }) {
  const t0 = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

/** A burst of filtered noise (splashes, knocks). */
function noise(a, { at = 0, dur = 0.2, gain = 0.1, freq = 900, type = 'lowpass' }) {
  const t0 = a.currentTime + at;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const f = a.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

// Five notes without a half-tone between them: any of them sounds right after any other. Two octaves and a bit.
const CHIMES = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760, 2093];

const SOUNDS = {
  move: (a) => {
    tone(a, { freq: 540, to: 400, dur: 0.06, gain: 0.09 });
    noise(a, { dur: 0.03, gain: 0.05, freq: 2400, type: 'bandpass' });
  },
  capture: (a) => {
    tone(a, { freq: 320, to: 150, type: 'triangle', dur: 0.12, gain: 0.14 });
    noise(a, { dur: 0.06, gain: 0.09, freq: 1800, type: 'bandpass' });
  },
  check: (a) => {
    tone(a, { freq: 660, type: 'square', dur: 0.07, gain: 0.05 });
    tone(a, { freq: 880, type: 'square', at: 0.08, dur: 0.09, gain: 0.05 });
  },
  box: (a) => tone(a, { freq: 620, to: 990, dur: 0.13, gain: 0.1 }),
  miss: (a) => noise(a, { dur: 0.32, gain: 0.12, freq: 700 }),
  hit: (a) => {
    tone(a, { freq: 190, to: 80, type: 'square', dur: 0.16, gain: 0.07 });
    noise(a, { dur: 0.2, gain: 0.12, freq: 1200 });
  },
  sunk: (a) => {
    SOUNDS.hit(a);
    tone(a, { freq: 420, to: 90, type: 'sawtooth', at: 0.12, dur: 0.45, gain: 0.05 });
  },
  win: (a) => [523, 659, 784, 1047].forEach((freq, k) => tone(a, { freq, type: 'triangle', at: k * 0.09, dur: 0.16, gain: 0.11 })),
  lose: (a) => [392, 330, 262].forEach((freq, k) => tone(a, { freq, type: 'triangle', at: k * 0.12, dur: 0.2, gain: 0.1 })),
  // The stamp, and the paper around it.
  press: (a) => {
    // Wood and brass taking the weight: two faint creaks, the second a little lower.
    tone(a, { freq: 148, to: 196, type: 'sawtooth', dur: 0.09, gain: 0.014 });
    tone(a, { freq: 172, to: 128, type: 'sawtooth', at: 0.1, dur: 0.12, gain: 0.011 });
    noise(a, { dur: 0.16, gain: 0.018, freq: 900, type: 'bandpass' });
  },
  stamp: (a) => {
    // The desk, deep; a knock small speakers can play too; the slap of rubber on paper.
    tone(a, { freq: 128, to: 44, dur: 0.26, gain: 0.42 });
    tone(a, { freq: 250, to: 92, type: 'triangle', dur: 0.09, gain: 0.2 });
    noise(a, { dur: 0.045, gain: 0.26, freq: 2100, type: 'bandpass' });
    noise(a, { dur: 0.15, gain: 0.2, freq: 380 });
  },
  punch: (a) => {
    // The jaws close, the paper gives way, the spring opens them again.
    noise(a, { dur: 0.022, gain: 0.3, freq: 3400, type: 'bandpass' });
    tone(a, { freq: 900, to: 280, type: 'triangle', dur: 0.045, gain: 0.14 });
    noise(a, { at: 0.085, dur: 0.025, gain: 0.09, freq: 4600, type: 'bandpass' });
  },
  paper: (a) => {
    noise(a, { dur: 0.24, gain: 0.055, freq: 3000, type: 'bandpass' });
    noise(a, { at: 0.05, dur: 0.2, gain: 0.035, freq: 5200, type: 'highpass' });
  },
  tap: (a) => {
    tone(a, { freq: 420, to: 260, dur: 0.035, gain: 0.05 });
    noise(a, { dur: 0.012, gain: 0.03, freq: 2600, type: 'bandpass' });
  },
  // Ticket Tower. Every drop thuds; a perfect one adds a chime, one note higher each time in a row.
  drop: (a) => {
    tone(a, { freq: 210, to: 92, type: 'triangle', dur: 0.09, gain: 0.2 });
    noise(a, { dur: 0.03, gain: 0.16, freq: 1900, type: 'bandpass' });
  },
  tear: (a) => {
    noise(a, { at: 0.02, dur: 0.05, gain: 0.11, freq: 4200, type: 'bandpass' });
    noise(a, { at: 0.06, dur: 0.09, gain: 0.08, freq: 2700, type: 'bandpass' });
  },
  chime: (a, streak = 1) => {
    const freq = CHIMES[Math.min(streak, CHIMES.length) - 1];
    tone(a, { freq, dur: 0.42, gain: 0.13 });
    tone(a, { freq: freq * 2, dur: 0.26, gain: 0.045 });
    tone(a, { freq: freq * 3.01, dur: 0.09, gain: 0.02 });
  },
  wider: (a) => [1, 1.25, 1.5, 2].forEach((k, i) => tone(a, { freq: 523 * k, type: 'triangle', at: 0.07 + i * 0.055, dur: 0.22, gain: 0.08 })),
  fall: (a) => {
    tone(a, { freq: 420, to: 105, dur: 0.42, gain: 0.1 });
    noise(a, { at: 0.06, dur: 0.3, gain: 0.07, freq: 2300, type: 'bandpass' });
    tone(a, { freq: 120, to: 48, at: 0.4, dur: 0.2, gain: 0.26 });
  },
  count: (a) => tone(a, { freq: 587, type: 'triangle', dur: 0.1, gain: 0.1 }),
  go: (a) => tone(a, { freq: 880, type: 'triangle', dur: 0.24, gain: 0.12 }),
  // The paper town (js/town/). A piece lands with a thump that is never quite the same; its neighbours answer up a
  // five-note scale, so any number of them sounds right. `at`: when, in seconds, since they answer in a wave.
  place: (a, floor = 1) => {
    const p = PITCHES[thuds++ % PITCHES.length] * (1 + (floor - 1) * 0.12);
    tone(a, { freq: 165 * p, to: 52 * p, dur: 0.22, gain: 0.4 });
    tone(a, { freq: 330 * p, to: 120 * p, type: 'triangle', dur: 0.07, gain: 0.14 });
    noise(a, { dur: 0.06, gain: 0.2, freq: 1100 * p });
    noise(a, { at: 0.05, dur: 0.13, gain: 0.05, freq: 3200 * p, type: 'bandpass' });
  },
  answer: (a, { n, at }) => {
    const freq = SCALE[Math.min(n, SCALE.length - 1)];
    tone(a, { freq, type: 'triangle', at, dur: 0.28, gain: 0.1 });
    tone(a, { freq: freq * 2, at, dur: 0.13, gain: 0.03 });
  },
  away: (a) => {
    noise(a, { dur: 0.16, gain: 0.1, freq: 2300, type: 'bandpass' });
    tone(a, { freq: 120, to: 70, at: 0.08, dur: 0.1, gain: 0.12 });
  },
  light: (a, n = 0) => tone(a, { freq: 900 + ((n * 137) % 420), dur: 0.07, gain: 0.06 }),
  // The departure board (js/board.js). `flap` plays up to 18 times a second: a few dry ticks, never quite
  // the same, far below every other sound. `clack`: the last flaps fall into place.
  flap: (a) => {
    for (let k = 0; k < 3; k++) {
      noise(a, { at: k * 0.017 + Math.random() * 0.012, dur: 0.006 + Math.random() * 0.005, gain: 0.022 + Math.random() * 0.016, freq: 2300 + Math.random() * 1900, type: 'bandpass' });
    }
  },
  clack: (a) => {
    noise(a, { dur: 0.016, gain: 0.075, freq: 2100, type: 'bandpass' });
    tone(a, { freq: 250, to: 130, type: 'triangle', dur: 0.04, gain: 0.04 });
    noise(a, { at: 0.032, dur: 0.012, gain: 0.04, freq: 2900, type: 'bandpass' });
  },
  draw: (a) => [440, 440].forEach((freq, k) => tone(a, { freq, type: 'triangle', at: k * 0.12, dur: 0.14, gain: 0.09 })),
};

/** Plays one of the sounds above, if sounds are on. `n`: which one, for a sound that has several (the chime). */
export function sound(name, n) {
  if (!SOUNDS[name] || !soundOn()) return;
  const a = audio();
  if (!a) return;
  try {
    SOUNDS[name](a, n);
  } catch {
    // No sound is better than a broken game.
  }
}
