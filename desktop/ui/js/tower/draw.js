// Draws one Ticket Tower on a canvas: the tickets, the torn pieces, the camera. It only looks at the state of
// logic.js and never changes it, so nothing here can touch a score. Sizes and colours come from the canvas itself
// (its CSS box and its --tw-* properties), so the same code draws a full game, half a screen or a small preview.

import { reducedMotion } from '../dom.js';
import { onDisplayChange } from '../display.js';
import { t } from '../i18n.js';

// How it feels, in seconds and pixels: safe to tune, the rules do not depend on any of it.
const VIEW = 10400; // how many units of logic.js fit across the canvas
const FALL = 0.06; // a dropped ticket reaches the tower
const SQUASH = 0.16; // and flattens under its own weight
const FLASH = 0.42; // the light of a perfect drop
const GROW = 0.34; // the ticket widens after five in a row
const LABEL = 0.95; // "Perfect" rises and fades
const CAMERA = 8; // the higher, the faster the camera follows
const GRAVITY = 1500;
const END = { hold: 0.4, down: 0.4, up: 1.2 }; // the last look at the tower: 2 seconds in all

const MARGIN = 5; // room around a ticket's picture for its torn edge
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);
const outBack = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** A number from 0 to 1 that is always the same for the same place: bars, teeth and scraps never flicker. */
function grain(a, b) {
  let n = Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Player 1 of two is jet red, player 2 and the solo game carbon purple (CSS gives --tw-accent). */
export class TowerView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.best = 0;
    this.state = null;
    this.ghost = null; // another tower to show small, at the side: { state, name }
    this.onStale = null; // asks the owner for a frame when nothing moves
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(canvas);
    this.stopDisplay = onDisplayChange(() => this.measure(true));
    // Text on a canvas does not wait for its font by itself.
    Promise.all(['700 16px "Courier Prime"', '700 16px "Barlow Condensed"', '800 16px "Barlow Condensed"'].map((f) => document.fonts.load(f))).then(
      () => this.measure(true),
      () => {},
    );
    this.measure(true);
  }

  destroy() {
    this.observer.disconnect();
    this.stopDisplay();
  }

  measure(force = false) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const dpr = Math.min(3, (window.devicePixelRatio || 1) * (Number(document.documentElement.style.zoom) || 1));
    if (!w || !h || (!force && w === this.w && h === this.h && dpr === this.dpr)) return;
    Object.assign(this, { w, h, dpr });
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = w / VIEW;
    this.row = Math.round(13 + w * 0.037);
    this.desk = Math.round(this.row * 0.9);
    this.floor = h - this.desk;
    const css = getComputedStyle(this.canvas);
    this.c = {};
    for (const name of ['stage', 'dot', 'paper', 'paper-2', 'head', 'head-ink', 'ink', 'line', 'desk', 'desk-ink', 'accent', 'accent-ink', 'flash', 'wall-ink', 'ghost']) {
      this.c[name] = css.getPropertyValue(`--tw-${name}`).trim() || '#000';
    }
    this.dots = this.makeDots();
    this.pictures = new Map();
    this.sliding = null;
    this.pieces = [];
    if (this.end) this.end.resized = true;
    if (this.state) {
      this.camera = this.cameraTarget();
      this.draw();
      this.onStale?.();
    }
  }

  /** Starts over on a new tower. `best`: how high the best one was, shown as a line. */
  reset(state, best = 0) {
    this.state = null;
    this.measure();
    this.state = state;
    this.best = best;
    this.time = 0;
    // What each landed ticket keeps of its picture: where the paper started, and the side that was torn.
    this.cuts = [{ x: state.tickets[0].x, w: state.tickets[0].w, side: 0 }];
    this.pictures?.clear();
    this.sliding = null;
    this.pieces = [];
    this.scraps = [];
    this.hit = null;
    this.label = null;
    this.end = null;
    this.shake = 0;
    this.gone = null;
    this.camera = 0;
    this.draw();
  }

  // ---------------------------------------------------------------- what happened

  landed(e, from) {
    const n = this.state.height;
    const still = reducedMotion();
    // A perfect or wider ticket is drawn whole; a torn one keeps the rest of the picture that slid in.
    this.cuts[n] = e.cut ? { x: from.x, w: from.w, side: e.cut.side } : { x: e.ticket.x, w: e.ticket.w, side: 0 };
    this.hit = { n, at: this.time, perfect: e.perfect, grew: e.grew, still };
    if (e.perfect) this.label = { at: this.time, streak: e.streak, grew: e.grew };
    if (e.cut && !still) {
      this.drop(n, from, e.cut, e.cut.side);
      this.tearScraps(n, e.cut);
    }
  }

  missed(e) {
    if (!reducedMotion()) {
      this.drop(this.state.height + 1, e.piece, e.piece, e.side);
      this.shake = 1;
    } else this.gone = e.piece;
  }

  /** Lets a piece of ticket `n` fall off, turning away from the tower. */
  drop(n, from, piece, side) {
    const w = piece.w * this.scale;
    const whole = piece.w === from.w;
    this.pieces.push({
      picture: this.picture(n, from, piece, whole ? 0 : -side, false),
      w,
      x: this.x(piece.x) + w / 2,
      y: this.rise(n) + this.gap() + this.row / 2,
      vx: side * (70 + 60 * grain(n, 3)),
      vy: whole ? 30 : 90,
      angle: 0,
      spin: side * clamp(260 / Math.max(w, 24), 1.6, 7),
    });
  }

  tearScraps(n, cut) {
    const x = this.x(cut.side > 0 ? cut.x : cut.x + cut.w);
    for (let i = 0; i < 7; i++) {
      this.scraps.push({
        x, y: this.rise(n) + this.row * grain(n, i),
        vx: cut.side * (30 + 150 * grain(i, n)) * (i % 3 ? 1 : -0.5),
        vy: 60 + 150 * grain(n + i, 5),
        size: 1.6 + 2.6 * grain(i, n + 9),
        turn: 9 * grain(i, 2),
        at: this.time,
      });
    }
  }

  /** The round is over: one look at the whole tower, from its first ticket to its last. */
  finish() {
    this.end = { at: this.time, top: this.camera, still: reducedMotion() || this.cameraTarget() === 0 };
  }

  /** Cuts the last look short (a click or a key). */
  skip() {
    if (this.end) this.end.at = -99;
  }

  /** Nothing left to draw: the owner may stop asking for frames. */
  get settled() {
    return this.end !== null && (this.end.still ? this.time - this.end.at > 0.5 : this.time - this.end.at > END.hold + END.down + END.up + 0.1);
  }

  /** A picture rather than a game: nothing flies, and the camera is already there. */
  still() {
    this.pieces = [];
    this.scraps = [];
    this.hit = null;
    this.label = null;
    if (this.w) this.camera = this.cameraTarget();
    this.draw();
  }

  // ---------------------------------------------------------------- where things are

  x(units) {
    return this.w / 2 + units * this.scale;
  }

  /** How high the bottom of ticket `n` is above the desk. */
  rise(n) {
    return n * this.row;
  }

  gap() {
    return Math.round(this.row * 0.34);
  }

  /** The screen y of the top of a ticket whose bottom is `rise` above the desk. */
  y(rise) {
    return this.floor - rise - this.row + this.camera;
  }

  cameraTarget() {
    return Math.max(0, this.rise(this.state.height + 2) + this.h * 0.34 - this.floor);
  }

  moveCamera(dt) {
    const target = this.cameraTarget();
    if (this.end && !this.end.still) {
      const s = this.time - this.end.at - END.hold;
      const { top } = this.end;
      // The same place in a canvas that changed size since: follow the target, not the old number.
      const last = this.end.resized ? target : top;
      if (s < 0) this.camera = last;
      else if (s < END.down) this.camera = last * (1 - ease(s / END.down));
      else this.camera = target * ease(Math.min(1, (s - END.down) / END.up));
      return;
    }
    if (reducedMotion() || Math.abs(target - this.camera) < 0.2) this.camera = target;
    else this.camera += (target - this.camera) * (1 - Math.exp(-dt * CAMERA));
  }

  // ---------------------------------------------------------------- pictures

  makeDots() {
    const size = 26;
    const c = document.createElement('canvas');
    c.width = c.height = Math.round(size * this.dpr);
    const g = c.getContext('2d');
    g.scale(this.dpr, this.dpr);
    g.fillStyle = this.c.dot;
    g.beginPath();
    g.arc(size / 2, size / 2, 1.1, 0, 7);
    g.fill();
    const p = this.ctx.createPattern(c, 'repeat');
    p.setTransform(new DOMMatrix().scale(1 / this.dpr));
    return p;
  }

  /**
   * The picture of what is left of ticket `n`: printed on the paper `from`, then torn down to `part`, on `side`.
   * Printed once, then only copied: a tall tower costs no more to draw than a small one.
   */
  picture(n, from, part, side, perfect) {
    const w = part.w * this.scale;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil((w + 2 * MARGIN) * this.dpr));
    c.height = Math.ceil((this.row + 1) * this.dpr);
    const g = c.getContext('2d');
    g.scale(this.dpr, this.dpr);
    g.translate(MARGIN, 0);
    const edge = side ? this.tornEdge(n, side > 0 ? w : 0) : null;
    if (edge) {
      g.beginPath();
      const far = side > 0 ? -MARGIN : w + MARGIN;
      g.moveTo(far, 0);
      for (const [x, y] of edge) g.lineTo(x, y);
      g.lineTo(far, this.row);
      g.closePath();
      g.save();
      g.clip();
    }
    g.save();
    g.translate((from.x - part.x) * this.scale, 0);
    this.print(g, n, from.w * this.scale, perfect);
    g.restore();
    if (edge) {
      g.restore();
      // The fibres of the torn paper.
      g.beginPath();
      edge.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = this.c.paper;
      g.lineWidth = 2.2;
      g.stroke();
      g.strokeStyle = this.c.line;
      g.lineWidth = 0.7;
      g.stroke();
    }
    return c;
  }

  tornEdge(n, x) {
    const teeth = 8;
    const bite = Math.min(4.4, this.row * 0.11);
    return Array.from({ length: teeth + 1 }, (_, i) => [x + (grain(n, i + 40) - 0.5) * bite, (i * this.row) / teeth]);
  }

  /** A freetime ticket, `w` wide: navy head with its number, "Admit one", perforation, and a stub with bars. */
  print(g, n, w, perfect) {
    const { c, row } = this;
    const r = Math.min(row * 0.16, w / 4);
    const head = Math.min(row * 1.35, w * 0.3);
    const stub = Math.min(row * 1.75, w * 0.3);
    g.save();
    g.beginPath();
    g.roundRect(0, 0, w, row, r);
    g.fillStyle = n % 2 ? c.paper : c['paper-2'];
    g.fill();
    g.clip();
    g.fillStyle = perfect ? c.accent : c.head;
    g.fillRect(0, 0, head, row);
    if (n && head > row * 0.8) {
      g.fillStyle = perfect ? c['accent-ink'] : c['head-ink'];
      g.font = `700 ${Math.round(row * 0.5)}px "Courier Prime", monospace`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText(String(n), head / 2, row * 0.66);
    }
    // The bars of the stub: wide and narrow, like a real one, and different on every ticket.
    g.fillStyle = c.ink;
    const right = w - row * 0.28;
    let x = w - stub + row * 0.3;
    for (let i = 0; x < right; i++) {
      const bar = 1 + Math.floor(3 * grain(n, i + 10)) * 0.9;
      if (x + bar > right) break;
      g.fillRect(x, row * 0.22, bar, row * 0.56);
      x += bar + 1.4 + 1.6 * grain(n, i + 70);
    }
    const room = w - head - stub - row * 0.5;
    const from = head + row * 0.28;
    if (room > row * 0.6) {
      const text = t('Admit one').toUpperCase();
      g.font = `700 ${Math.round(row * 0.5)}px "Barlow Condensed", sans-serif`;
      g.textAlign = 'left';
      const size = g.measureText(text).width;
      if (size < room) g.fillText(text, from, row * 0.67);
      // A typed line fills what is left of the paper.
      const start = size < room ? from + size + row * 0.35 : from;
      const end = head + room + row * 0.1;
      g.globalAlpha = 0.35;
      if (end - start > row * 0.4) {
        g.fillRect(start, row * 0.36, end - start, 1.2);
        g.fillRect(start, row * 0.6, (end - start) * (0.45 + 0.4 * grain(n, 8)), 1.2);
      }
      g.globalAlpha = 1;
    }
    // The perforation, then its two notches, cut right through.
    if (stub > row * 0.5) {
      g.strokeStyle = c.ink;
      g.globalAlpha = 0.55;
      g.lineWidth = 1.2;
      g.setLineDash([2.5, 2.5]);
      g.beginPath();
      g.moveTo(w - stub, 4);
      g.lineTo(w - stub, row - 3);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }
    g.restore();
    g.beginPath();
    g.roundRect(0.5, 0.5, w - 1, row - 1, r);
    g.strokeStyle = c.line;
    g.lineWidth = 1;
    g.stroke();
    if (stub > row * 0.5) {
      g.globalCompositeOperation = 'destination-out';
      for (const y of [0, row]) {
        g.beginPath();
        g.arc(w - stub, y, row * 0.1, 0, 7);
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
  }

  ticketPicture(n) {
    let p = this.pictures.get(n);
    if (!p) {
      const ticket = this.state.tickets[n];
      p = this.picture(n, this.cuts[n], ticket, this.cuts[n].side, ticket.perfect);
      this.pictures.set(n, p);
    }
    return p;
  }

  // ---------------------------------------------------------------- one frame

  /** Moves everything that only decorates by `dt` seconds, then draws. `ahead`: the part of a tick since the last. */
  frame(dt, ahead = 0) {
    if (!this.state || !this.w) return;
    this.time += dt;
    this.moveCamera(dt);
    this.shake = this.shake > 0.02 ? this.shake * Math.exp(-dt * 9) : 0;
    for (const p of this.pieces) {
      p.vy -= GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
    }
    this.pieces = this.pieces.filter((p) => p.y > this.camera - this.desk - 200); // until they leave the screen
    for (const s of this.scraps) {
      s.vy -= GRAVITY * 0.45 * dt;
      s.vx *= Math.exp(-dt * 2.5);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.scraps = this.scraps.filter((s) => this.time - s.at < 0.9);
    this.draw(ahead);
  }

  draw(ahead = 0) {
    if (!this.state || !this.w) return;
    const { ctx: g, c, state } = this;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = c.stage;
    g.fillRect(0, 0, this.w, this.h);
    this.drawWall(g);
    if (this.shake) g.translate(Math.sin(this.time * 70) * 5 * this.shake, 0);
    this.drawDesk(g);
    if (this.ghost) this.drawGhost(g);
    const first = Math.max(0, Math.floor((this.camera - this.desk) / this.row) - 1);
    for (let n = first; n <= state.height; n++) {
      if (this.y(this.rise(n)) < -this.row * 2) break;
      this.drawTicket(g, n);
    }
    if (state.slide) this.drawSlide(g, state.slide, ahead);
    this.drawFalling(g);
    this.drawLabel(g);
  }

  /** Behind the tower: dots that pass more slowly than the tickets, and the height, every ten tickets. */
  drawWall(g) {
    const shift = (this.camera * 0.5) % 26;
    g.save();
    g.translate(0, shift);
    g.fillStyle = this.dots;
    g.fillRect(0, -shift, this.w, this.h);
    g.restore();
    g.fillStyle = this.c['wall-ink'];
    g.font = `700 ${Math.round(11 + this.w * 0.006)}px "Courier Prime", monospace`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    const from = Math.max(1, Math.floor((this.camera - this.desk) / this.row / 10));
    for (let k = from; ; k++) {
      const y = this.y(this.rise(10 * k));
      if (y < -10) break;
      if (y > this.h) continue;
      const clear = clamp((y - 84) / 24, 0, 1); // not under the score
      g.globalAlpha = 0.3 * clear;
      g.fillRect(0, Math.round(y), 10, 1.5);
      g.globalAlpha = 0.75 * clear;
      g.fillText(String(10 * k), 14, y + 1.5);
    }
    if (this.best > 2) {
      const y = Math.round(this.y(this.rise(this.best)));
      if (y > 84 && y < this.h) {
        g.globalAlpha = 0.8;
        g.strokeStyle = this.c['wall-ink'];
        g.lineWidth = 1.5;
        g.setLineDash([6, 5]);
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(this.w, y);
        g.stroke();
        g.setLineDash([]);
        g.textAlign = 'right';
        g.textBaseline = 'alphabetic';
        g.font = `700 ${Math.round(12 + this.w * 0.005)}px "Barlow Condensed", sans-serif`;
        g.fillText(t('Your best').toUpperCase(), this.w - 8, y - 5);
      }
    }
    g.globalAlpha = 1;
  }

  /**
   * Your friend's tower, as they built it: flat, pale and narrow, at the same height as yours and outside the place
   * where tickets land. Your own ticket passes in front of it. When its top is out of sight, a mark says where it is.
   */
  drawGhost(g) {
    const { state, name } = this.ghost;
    const middle = this.x(4350);
    const thin = this.scale * 0.26;
    g.fillStyle = this.c.ghost;
    const first = Math.max(0, Math.floor((this.camera - this.desk) / this.row));
    for (let n = first; n <= state.height; n++) {
      const y = this.y(this.rise(n));
      if (y < -this.row) break;
      const { x, w } = state.tickets[n];
      g.fillRect(middle + x * thin, y + 1, Math.max(2, w * thin), this.row - 2);
    }
    const ceiling = 96; // under the scores
    const top = this.y(this.rise(state.height));
    const y = clamp(top - 7, ceiling, this.h - 12);
    const ahead = top - 7 < ceiling;
    const below = top - 7 > this.h - 12;
    g.fillStyle = this.c['wall-ink'];
    g.globalAlpha = 0.85;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `700 ${Math.round(11 + this.w * 0.004)}px "Barlow Condensed", "Barlow", sans-serif`;
    const room = 2 * (this.w - middle) - 8;
    let text = name;
    while (text.length > 1 && g.measureText(text).width > room) text = text.slice(0, -1);
    if (text !== name) text = `${text.slice(0, -1)}.`;
    g.fillText(text, middle, y);
    if (ahead || below) {
      const tip = ahead ? y - 20 : y + 10;
      const base = ahead ? tip + 6 : tip - 6;
      g.beginPath();
      g.moveTo(middle, tip);
      g.lineTo(middle - 6, base);
      g.lineTo(middle + 6, base);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  /** The counter the tower stands on. */
  drawDesk(g) {
    const y = this.floor + this.camera;
    if (y > this.h) return;
    g.fillStyle = this.c.desk;
    g.fillRect(-10, y, this.w + 20, this.desk + 10);
    g.fillStyle = this.c['desk-ink'];
    g.globalAlpha = 0.5;
    for (let x = 6; x < this.w; x += 11) g.fillRect(x, y + 4, 5, 1.5);
    g.globalAlpha = 0.9;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 ${Math.round(this.desk * 0.52)}px "Barlow Condensed", sans-serif`;
    g.fillText('FREETIME', this.w / 2, y + this.desk * 0.6);
    g.globalAlpha = 1;
  }

  drawTicket(g, n) {
    const ticket = this.state.tickets[n];
    const picture = this.ticketPicture(n);
    const snap = (v) => Math.round(v * this.dpr) / this.dpr;
    const hit = this.hit;
    const since = hit ? this.time - hit.at : 9;
    const w = ticket.w * this.scale;
    let y = this.y(this.rise(n));
    let x = this.x(ticket.x);
    let sx = 1;
    let sy = 1;
    if (hit && !hit.still && since < 0.6) {
      const after = since - FALL;
      if (n === hit.n) {
        if (after < 0) y -= this.gap() * (1 - (since / FALL) ** 2);
        else if (after < SQUASH) sy = 1 - 0.2 * Math.sin((Math.PI * after) / SQUASH) * (1 - after / SQUASH);
        if (hit.grew) sx = 1 - (hit.grew / ticket.w) * (1 - (after < 0 ? 0 : outBack(Math.min(1, after / GROW))));
      } else if (after > 0) {
        // The tickets below give way a little, less and less further down.
        y += 2.6 * Math.exp(-after * 16) * Math.cos(after * 34) * Math.exp((n - hit.n) * 0.45);
      }
    }
    const left = x + (w * (1 - sx)) / 2;
    const top = y + this.row * (1 - sy);
    const still = sx === 1 && sy === 1;
    g.drawImage(picture, still ? snap(left - MARGIN) : left - MARGIN * sx, still ? snap(top) : top,
      (picture.width / this.dpr) * sx, (picture.height / this.dpr) * sy);
    if (hit && n === hit.n && hit.perfect && since < FLASH) this.drawFlash(g, left, top, w * sx, since / FLASH, hit);
  }

  drawFlash(g, x, y, w, k, hit) {
    g.globalAlpha = (1 - k) ** 2 * 0.85;
    g.fillStyle = this.c.flash;
    g.fillRect(x, y, w, this.row);
    // A frame of ink leaves the ticket, wider after five in a row.
    const grow = hit.still ? 3 : 3 + (hit.grew ? 26 : 15) * (1 - (1 - k) ** 3);
    g.globalAlpha = 1 - k;
    g.strokeStyle = this.c.accent;
    g.lineWidth = hit.grew ? 4 : 2.5;
    g.beginPath();
    g.roundRect(x - grow, y - grow * 0.6, w + 2 * grow, this.row + grow * 1.2, 5 + grow * 0.4);
    g.stroke();
    g.globalAlpha = 1;
  }

  drawSlide(g, s, ahead) {
    const n = this.state.height + 1;
    if (!this.sliding || this.sliding.n !== n) this.sliding = { n, picture: this.picture(n, s, s, 0, false) };
    const x = this.x(s.x + s.dir * s.speed * ahead);
    const y = this.y(this.rise(n)) - this.gap();
    g.globalAlpha = 0.12;
    g.fillStyle = '#000';
    g.fillRect(x + 3, y + 5, s.w * this.scale - 3, this.row);
    g.globalAlpha = 1;
    g.drawImage(this.sliding.picture, x - MARGIN, y, this.sliding.picture.width / this.dpr, this.sliding.picture.height / this.dpr);
  }

  drawFalling(g) {
    // Without movement, the ticket that missed simply stays where it was, pale.
    if (this.gone) {
      g.globalAlpha = 0.45;
      const p = this.picture(this.state.height + 1, this.gone, this.gone, 0, false);
      g.drawImage(p, this.x(this.gone.x) - MARGIN, this.y(this.rise(this.state.height + 1)) - this.gap(), p.width / this.dpr, p.height / this.dpr);
      g.globalAlpha = 1;
    }
    for (const p of this.pieces) {
      g.save();
      g.translate(p.x, this.floor - p.y + this.camera);
      g.rotate(p.angle);
      g.drawImage(p.picture, -p.w / 2 - MARGIN, -this.row / 2, p.picture.width / this.dpr, p.picture.height / this.dpr);
      g.restore();
    }
    g.fillStyle = this.c.paper;
    g.strokeStyle = this.c.line;
    g.lineWidth = 0.6;
    for (const s of this.scraps) {
      g.save();
      g.globalAlpha = clamp((0.9 - (this.time - s.at)) * 3, 0, 1);
      g.translate(s.x, this.floor - s.y + this.camera);
      g.rotate(s.turn * (this.time - s.at) * 2);
      g.beginPath();
      g.moveTo(-s.size, -s.size * 0.6);
      g.lineTo(s.size, -s.size * 0.3);
      g.lineTo(s.size * 0.2, s.size);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
  }

  /** "Perfect", above the next ticket, where the eyes already are. */
  drawLabel(g) {
    if (!this.label || this.end) return;
    const k = (this.time - this.label.at) / LABEL;
    if (k >= 1) return;
    const { streak, grew } = this.label;
    const text = grew ? t('Wider!') : t('Perfect!');
    const size = Math.round((grew ? 20 : 16) + this.w * 0.016);
    const up = reducedMotion() ? 10 : 18 * (1 - (1 - k) ** 3);
    g.globalAlpha = clamp((1 - k) * 2.2, 0, 1);
    g.fillStyle = this.c['wall-ink'];
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `800 ${size}px "Barlow Condensed", sans-serif`;
    const y = this.y(this.rise(this.hit.n + 1)) - this.gap() - 8 - up;
    g.fillText(streak > 1 && !grew ? `${text.toUpperCase()}  × ${streak}` : text.toUpperCase(), this.w / 2, y);
    g.globalAlpha = 1;
  }
}
