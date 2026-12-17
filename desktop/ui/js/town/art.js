// The pieces of the paper town: plain folded-paper shapes, as SVG text. The real art comes later, if people like the town.
//
// A cell is 100 wide and 82 deep. Pieces stand up from a base line at the front (F), like a pop-up card seen from the
// front: a point `z` above the sheet is drawn `z` higher. B is the line at their back.
// Everything here is made of numbers and of the fixed class names below, never of a title or anything a person wrote:
// that is what makes it safe to put in the page as markup.

import { E, N, S, TALL, W } from './rules.js';

export const CW = 100, CH = 82, F = 72;
const B = 34;

// Every class gets "tw-" in front, so that the app's own styles never reach a piece, nor the other way round.
const named = new Map();
const cl = (cls) => {
  if (!named.has(cls)) named.set(cls, cls.split(" ").map((c) => `tw-${c}`).join(" "));
  return named.get(cls);
};
const poly = (cls, ...pts) => `<path class="${cl(cls)}" d="M${pts.map((p) => p.join(" ")).join("L")}Z"/>`;
const box = (cls, x, y, w, h, r = 0) => `<rect class="${cl(cls)}" x="${x}" y="${y}" width="${w}" height="${h}"${r ? ` rx="${r}"` : ""}/>`;
const dot = (cls, x, y, rx, ry = rx) => `<ellipse class="${cl(cls)}" cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`;
const line = (cls, d) => `<path class="${cl(cls)}" d="${d}"/>`;

/** A wall folded down the middle: the left half catches the light. */
const wall = (x0, x1, y0, y1) => {
  const m = (x0 + x1) / 2;
  return box("a", x0, y0, m - x0, y1 - y0) + box("b", m, y0, x1 - m, y1 - y0);
};
const panes = (xs, y, w = 9, h = 11) => xs.map((x) => box("w", x - w / 2, y, w, h)).join("");
const doorway = (x, w = 12, h = 18) => line("k", `M${x - w / 2} ${F}v${-(h - w / 2)}a${w / 2} ${w / 2} 0 0 1 ${w} 0v${h - w / 2}Z`);
const bulbs = (pts, cls = "bulb") => pts.map(([x, y]) => dot(cls, x, y, 2.3)).join("");

/** The soft shadow of something `h` high standing between x0 and x1: light comes from the top left. */
const cast = (x0, x1, h) => {
  const far = Math.min(h * 0.42, 52), up = far * 0.3;
  return poly("shade", [x0, F], [x1, F], [x1 + far, F - up], [x1 + far, B - up + 8], [x1, B + 4])
    + poly("shade", [x0 + 2, F + 3], [x1 + 2, F + 3], [x1 + far * 0.7, F - up * 0.5], [x1 + far * 0.6, B + 6], [x1, B + 8]);
};

const flag = (x, y, seed) => line("pole", `M${x} ${y}v-18`) + poly("x", [x, y - 18], [x + 14, y - 13.5 - (seed % 2)], [x, y - 8]);
const pennant = (x, y) => line("pole", `M${x} ${y}v-13`) + poly("x", [x, y - 13], [x - 10, y - 9.5], [x, y - 6]);

/** A gable facing you: two slopes going back, a folded front. */
const gable = (x0, x1, y, rise) => {
  const m = (x0 + x1) / 2, back = F - B;
  return poly("r", [x0 - 4, y + 4], [m, y - rise], [m, y - rise - back], [x0 - 4, y + 4 - back])
    + poly("s", [x1 + 4, y + 4], [m, y - rise], [m, y - rise - back], [x1 + 4, y + 4 - back])
    + poly("a", [x0, y + 0.5], [m, y - rise], [m, y + 0.5]) + poly("b", [m, y + 0.5], [m, y - rise], [x1, y + 0.5])
    + line("edge", `M${x0 - 4} ${y + 4}L${m} ${y - rise}L${x1 + 4} ${y + 4}`);
};
const pyramid = (x0, x1, y, top) => {
  const m = (x0 + x1) / 2, back = F - B;
  return poly("s", [x0 - 3, y + 2], [x0 - 3, y + 2 - back], [m, top]) + poly("s", [x1 + 3, y + 2], [x1 + 3, y + 2 - back], [m, top])
    + poly("r", [x0 - 3, y + 2], [m, top], [m, y + 2]) + poly("s", [m, y + 2], [m, top], [x1 + 3, y + 2]);
};
const flatRoof = (x0, x1, y) => {
  const back = F - B;
  return box("r", x0, y - back, x1 - x0, back) + box("t", x0 + 4, y - back + 4, x1 - x0 - 8, back - 5);
};

const height = (n) => 34 + 26 * (n - 1);
const sides = (view, side) => ((side === E ? view.e : view.w) === "terrace" ? 0 : view.n >= TALL ? 20 : 14);

function lighthouse(v) {
  const h = height(v.n) + 10, y = F - h, half = (t) => 22 - 8 * t;
  let out = poly("beam", [50, y - 8], [190, y - 46], [190, y + 22]) + poly("beam", [50, y - 8], [-90, y - 30], [-90, y + 6]);
  out += poly("a", [50 - half(0), F], [50 - half(1), y], [50, y], [50, F]) + poly("b", [50, F], [50, y], [50 + half(1), y], [50 + half(0), F]);
  for (let band = 0; band < v.n + 1; band++) {
    const t0 = (band * 2 + 1) / (v.n * 2 + 3), t1 = (band * 2 + 2) / (v.n * 2 + 3);
    out += poly("s", [50 - half(t0), F - h * t0], [50 - half(t1), F - h * t1], [50 + half(t1), F - h * t1], [50 + half(t0), F - h * t0]);
  }
  out += doorway(50) + box("k", 32, y - 3, 36, 4) + box("w lamp", 41, y - 17, 18, 14) + poly("s", [37, y - 17], [50, y - 31], [63, y - 17]);
  return { stand: out + (v.v ? flag(50, y - 29, v.v) : ""), tall: h + 30, x0: 30, x1: 70 };
}

function house(v) {
  if (v.tags.includes("lighthouse")) return lighthouse(v);
  const x0 = sides(v, W), x1 = 100 - sides(v, E), h = height(v.n), y = F - h;
  const row = v.e === "terrace" || v.w === "terrace";
  let out = "";
  if (v.n === 1) {
    if (row) {
      out += box(v.seed % 2 ? "r" : "r2", x0 - (v.w === "terrace" ? 0 : 4), y - 36, x1 - x0 + (v.w === "terrace" ? 0 : 4) + (v.e === "terrace" ? 0 : 4), 39);
      out += line("fold", `M${x0} ${y - 17}H${x1}`);
      if (v.seed % 3 !== 1) out += box("b", 66, y - 44, 11, 18) + box("k", 64, y - 46, 15, 4);
    } else out += gable(x0, x1, y, 19);
  } else if (v.n === 2) out += gable(x0, x1, y, 24);
  else if (v.v === 2) out += flatRoof(x0, x1, y);
  else out += pyramid(x0, x1, y, y - 40 - (v.n - TALL) * 12);
  out += wall(x0, x1, y, F);
  for (let floor = 1; floor < v.n; floor++) {
    const fy = F - 34 - 26 * (floor - 1);
    out += line("fold", `M${x0} ${fy}H${x1}`) + panes((v.seed + floor) % 3 ? [37, 63] : [33, 50, 67], fy - 19);
  }
  out += doorway(v.seed % 3 === 0 && v.n === 1 ? 36 : 50);
  out += v.seed % 3 === 0 && v.n === 1 ? panes([62], F - 25, 16, 12) : panes([v.n >= TALL ? 33 : 28, v.n >= TALL ? 67 : 72], F - 25);
  if (v.n === 1 && !row) out += dot("w", 50, y - 5, 3.6);
  const top = v.n >= 3 ? (v.v === 2 ? y : y - 38 - (v.n - TALL) * 12) : y - (v.n === 1 && row ? 34 : 18);
  if (v.n === 4 && v.v === 2) for (const x of [x0, x0 + 18, x1 - 28, x1 - 10]) out += box("a", x, y - 7, 10, 8);
  if (v.n === 4 && v.v === 1) out += line("pole", `M50 ${top}v-16M42 ${top - 9}h16`) + poly("x", [58, top - 13], [66, top - 9], [58, top - 5]);
  else if (v.n === 4) out += flag(50, top, v.seed);
  // The bridge to the next tower.
  if (v.e === "skybridge") {
    out += box("b", x1, F - 54, 40, 15) + box("s", x1 - 1, F - 60, 42, 7) + box("k", x1, F - 40, 40, 3) + panes([x1 + 11, x1 + 29], F - 51, 8, 8);
  }
  if (v.join & S) {
    for (const x of [5, 11, 89, 95]) out += box("t", x - 2, F - 3, 4, 13) + box("t", x - 2, F + 14, 4, 13);
    out += line("rail", `M3 ${F + 3}h10M3 ${F + 20}h10M87 ${F + 3}h10M87 ${F + 20}h10`);
  }
  return { stand: `<g class="tw-roof${(v.seed + v.v) % 3}">${out}</g>`, tall: h + (v.n >= TALL ? 34 : 16), x0, x1 };
}

function cafe(v) {
  const h = height(v.n) + 2, y = F - h, x0 = 10, x1 = 90;
  let out = flatRoof(x0, x1, y) + wall(x0, x1, y, F);
  if (v.n > 1) out += line("fold", `M${x0} ${y + 26}H${x1}`) + panes([28, 50, 72], y + 7);
  out += box("w", 16, F - 20, 40, 14) + doorway(72);
  for (let s = 0; s < 8; s++) out += poly((s + v.v) % 2 ? "a" : "x", [12 + s * 9.5, F - 33], [21.5 + s * 9.5, F - 33], [21.5 + s * 10.2 - 1.5, F - 21], [9.5 + s * 10.2, F - 21]);
  // A cup on the roof.
  out += line("a", `M40 ${y - 22}h18v9a9 9 0 0 1 -18 0Z`) + line("handle", `M58 ${y - 19}h3a4 4 0 0 1 0 8h-4`) + line("steam", `M46 ${y - 26}q-3 -4 0 -8M53 ${y - 26}q-3 -4 0 -8`);
  return { stand: out, tall: h + 6, x0, x1 };
}

function library(v) {
  const h = height(v.n) + 4, y = F - h, x0 = 8, x1 = 92;
  let out = box("r", x0, y - 38, x1 - x0, 38);
  if (v.clock) {
    const t = y - 34;
    out += pyramid(37, 63, t - 14, t - 52) + wall(37, 63, t - 14, y - 2) + dot("w face", 50, t + 1, 9.5) + line("hands", `M50 ${t + 1}v-6M50 ${t + 1}h4.5`);
  }
  out += poly("a", [x0 - 3, y + 2], [50, y - 18], [50, y + 2]) + poly("b", [50, y + 2], [50, y - 18], [x1 + 3, y + 2]);
  if (!v.clock) out += dot("k", 50, y - 6, 4);
  out += wall(x0, x1, y + 2, F);
  if (v.n > 1) out += panes([22, 36, 50, 64, 78], y + 9) + box("a", x0 - 2, y + 25, x1 - x0 + 4, 4);
  out += box("w", 16, F - 30, 68, 24) + doorway(50, 14, 24);
  for (const x of [12, 28, 64, 80]) out += box("a", x, F - 33, 8, 28) + box("b", x + 5, F - 33, 3, 28);
  out += box("t", x0 - 2, F - 5, x1 - x0 + 4, 3) + box("r", x0 - 4, F - 2, x1 - x0 + 8, 4);
  if (v.v) out += pennant(20, y) + (v.v > 1 ? flag(80, y, 0) : "");
  return { stand: out, tall: h + (v.clock ? 50 : 10), x0, x1 };
}

function cinema(v) {
  const h = height(v.n) + 12, y = F - h, x0 = 8, x1 = 92, on = v.tags.includes("premiere");
  let out = flatRoof(x0, x1, y) + wall(x0, x1, y, F);
  if (v.n > 1) out += panes([24, 76], y + 12) + line("fold", `M${x0} ${y + 28}H${x1}`);
  // The sign: a film strip standing on the front, then the canopy.
  const top = y - 18;
  out += box("k", 41, top, 18, F - 28 - top, 2);
  for (let s = top + 5; s < F - 36; s += 10) out += box(on ? "bulb" : "a", 46, s, 8, 6);
  out += box("w", 18, F - 19, 20, 16) + box("w", 62, F - 19, 20, 16) + doorway(50, 16, 20);
  out += poly("s", [6, F - 30], [94, F - 30], [98, F - 20], [2, F - 20]);
  out += bulbs([8, 22, 36, 50, 64, 78, 92].map((x) => [x, F - 24]), on ? "bulb" : "a");
  if (v.v) out += pennant(16, y) + (v.v > 1 ? flag(84, y, 1) : "");
  return { stand: out, tall: h + 14, x0, x1 };
}

const pine = (x, y, s) => line("trunk", `M${x} ${y}v${-9 * s}`) + [0, 1, 2].map((t) => {
  const w = (17 - t * 4) * s, b = y - (7 + t * 12) * s, top = b - 21 * s;
  return poly("g", [x - w, b], [x, top], [x, b]) + poly("h", [x, b], [x, top], [x + w, b]);
}).join("");
const round = (x, y, s) => {
  const c = y - 31 * s, p = [[0, -20], [13, -14], [19, 0], [13, 13], [0, 18]];
  return line("trunk", `M${x} ${y}v${-18 * s}`)
    + poly("g", ...p.map(([a, b]) => [x - a * s, c + b * s])) + poly("h", ...p.map(([a, b]) => [x + a * s, c + b * s]));
};

/** A string of lanterns between a tree and the building on one of its sides. Drawn by the tree. */
function strings(sidesOn, top) {
  const out = [];
  const string = (x1, y1, x2, y2) => {
    const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + 44 * t * (1 - t)];
    out.push(line("string", `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + 22} ${x2} ${y2}`), bulbs([0.2, 0.4, 0.6, 0.8].map(at)));
  };
  if (sidesOn & W) string(42, top, -12, 40);
  if (sidesOn & E) string(58, top, 112, 40);
  if (sidesOn & N) string(44, top, 18, -42);
  if (sidesOn & S) string(60, top, 84, 106);
  return out.join("");
}

function tree(v) {
  const kind = (v.seed + v.v) % 3, size = v.n === 2 ? 1.5 : 1.08, one = kind === 1 ? round : pine;
  const garden = v.tags.includes("garden"), wood = v.tags.includes("wood");
  let out = "";
  if (wood) out += pine(22, 44, 0.72) + (v.seed % 2 ? pine : round)(80, 48, 0.7);
  out += v.cabin ? cabin() : one(50, F - 6, size);
  if (garden) for (const [x, y] of [[40, 34], [58, 30], [47, 20], [60, 44], [38, 46]]) out += dot("x", x, y + 4, 2.6);
  if (wood) out += v.deer
    ? line("deer", "M72 78v-9h14v9M73 69l-3 -9M70 60l-5 2M71 60l-2 -7M71 60l4 -6") + poly("k", [70, 60], [74, 67], [88, 66], [87, 73], [71, 73])
    : pine(20 + (v.seed % 3) * 4, 77, 0.45);
  if (v.lines) out += strings(v.lines, v.n === 2 ? 24 : 34);
  if (v.tags.includes("lanterns")) out += bulbs([[43, 44], [56, 40], [50, 31], [58, 52], [44, 55]]);
  return { stand: out, tall: 42 * size, x0: 40, x1: 60 };
}

function path(v) {
  const cls = v.v === 1 ? "p cobble" : "p";
  const r = v.round ? 36 : 21;
  let ground = v.v === 2 ? "" : dot(cls, 50, 43, r, r * 0.8);
  const arms = [[N, 31, -0.5, 38, 43], [S, 31, 43, 38, 39.5], [W, -0.5, 28, 51, 30], [E, 50, 28, 50.5, 30]];
  for (const [bit, x, y, w, h] of arms) if (v.join & bit) ground += v.v === 2 ? "" : box(cls, x, y, w, h);
  const slabs = [[50, 43]];
  if (v.join & N) slabs.push([48, 9], [53, 26]);
  if (v.join & S) slabs.push([47, 60], [52, 76]);
  if (v.join & W) slabs.push([9, 45], [29, 41]);
  if (v.join & E) slabs.push([71, 45], [91, 41]);
  if (v.v === 2) ground += slabs.map(([x, y], s) => dot("p", x, y, 10 - (s % 2), 6.5)).join("");
  else ground += slabs.slice(1).map(([x, y]) => dot("pebble", x, y, 3, 2)).join("");
  let stand = "";
  if (v.tags.includes("premiere")) {
    const c = v.carpet;
    if (c & (E | W)) ground += box("x", c & W ? -0.5 : 43, 37, (c & W ? 43.5 : 7) + (c & E ? 50.5 : 7), 12);
    if (c & (N | S)) ground += box("x", 43, c & N ? -0.5 : 37, 14, (c & N ? 37.5 : 6) + (c & S ? 45.5 : 6));
    if (!c) stand += line("post", "M14 30V2M86 30V2") + line("string", "M14 4Q50 20 86 4") + bulbs([[26, 8], [38, 11], [50, 12], [62, 11], [74, 8]]);
  }
  if (v.round) {
    ground += dot("t", 50, 43, 17, 12);
    stand += box("b", 46, 28, 8, 16) + dot("a", 50, 28, 12, 4.5) + line("jet", "M50 27v-14M50 13q-8 2 -9 12M50 13q8 2 9 12");
  }
  if (v.tags.includes("street")) {
    const lamp = (x, y) => dot("glow", x, y, 30, 19) + line("post", `M${x} ${y}v-40`) + poly("s", [x - 7, y - 47], [x, y - 54], [x + 7, y - 47]) + box("bulb", x - 4.5, y - 47, 9, 9);
    stand += v.join & (N | S) ? lamp(20, 30) + lamp(80, 66) : lamp(24, 24) + lamp(76, 24);
  } else if (v.bench) stand += box("r", 14, 13, 24, 5) + box("s", 14, 20, 24, 4) + line("post", "M17 24v5M35 24v5");
  if (v.tags.includes("tables")) stand += table(80, 70, v.seed);
  return { ground, stand };
}

const table = (x, y, seed) => line("post", `M${x} ${y}v-32`) + dot("b", x, y - 11, 11, 4.5) + dot("a", x, y - 13, 11, 4.5)
  + box("s", x - 18, y - 8, 6, 8, 1) + box("s", x + 12, y - 8, 6, 8, 1)
  + poly(seed % 2 ? "x" : "a", [x - 18, y - 27], [x, y - 40], [x, y - 25]) + poly("r", [x, y - 25], [x, y - 40], [x + 18, y - 27]);

function square(v) {
  const g = (bit) => (v.join & bit ? -0.5 : 5);
  const x = g(W), y = g(N), w = 100 - x - g(E), h = 82 - y - g(S);
  let ground = box("q", x, y, w, h, v.join ? 0 : 3)
    + line("tiles", [25, 50, 75].map((c) => `M${c} ${y}v${h}`).join("") + [27.3, 54.6].map((c) => `M${x} ${c}h${w}`).join(""));
  let stand = "";
  if (v.tags.includes("premiere")) {
    stand += line("post", "M18 34V4M82 34V4") + line("string", "M18 6Q50 22 82 6") + bulbs([[28, 10], [39, 13], [50, 14], [61, 13], [72, 10]]);
  }
  if (v.tags.includes("tables")) stand += table(28, 48, 1) + table(72, 70, v.seed + 1);
  else if (v.v === 1) stand += box("b", 39, 44, 22, 14) + box("a", 37, 41, 26, 5) + line("k", "M46 41l1 -14h6l1 14Z") + dot("k", 50, 22, 4.5);
  else if (v.v === 2) stand += box("s", 28, 46, 44, 11) + [32, 40, 48, 56, 64].map((c, n) => dot(n % 2 ? "x" : "h", c + 2, 45, 5)).join("");
  else if (!v.tags.includes("premiere")) ground += dot("t", 50, 41, 13, 9);
  return { ground, stand };
}

function water(v) {
  const g = (bit) => (v.join & bit ? -0.5 : 5);
  const x = g(W), y = g(N), x2 = 100 - g(E), y2 = 82 - g(S);
  const c = (a, b) => (v.join & (a | b) ? 0 : 20);
  const nw = c(N, W), ne = c(N, E), se = c(S, E), sw = c(S, W);
  const shape = `M${x + nw} ${y}H${x2 - ne}q${ne} 0 ${ne} ${ne * 0.8}V${y2 - se * 0.8}q0 ${se * 0.8} ${-se} ${se * 0.8}H${x + sw}q${-sw} 0 ${-sw} ${-sw * 0.8}V${y + nw * 0.8}q0 ${-nw * 0.8} ${nw} ${-nw * 0.8}Z`;
  let ground = line("water", shape), stand = "";
  // The sheet is cut out: its thickness shows along the far bank.
  if (!(v.join & N)) ground += line("bank", `M${x + (nw ? 5 : 0)} ${y + (nw ? 10 : 2.5)}${nw ? `Q${x + 7} ${y + 2.5} ${x + nw} ${y + 2.5}` : ""}H${x2 - ne}${ne ? `Q${x2 - 7} ${y + 2.5} ${x2 - 5} ${y + 10}` : ""}`);
  ground += line("ripple", v.seed % 2 ? "M24 34q6 -5 12 0t12 0M56 58q6 -5 12 0t12 0" : "M52 30q6 -5 12 0t12 0M20 56q6 -5 12 0t12 0");
  if (v.tags.includes("garden")) {
    stand += dot("b", 50, 52, 25, 11) + dot("water", 50, 50, 20, 8) + box("a", 46, 24, 8, 26) + dot("a", 50, 25, 13, 5) + line("jet", "M50 24v-18M50 6q-11 3 -13 18M50 6q11 3 13 18");
    return { ground, stand };
  }
  if (v.bridge === "ew") {
    stand += line("a", "M-1 48Q50 18 101 48V62Q50 34 -1 62Z") + line("b", "M-1 62Q50 34 101 62V67Q50 41 -1 67Z") + line("rails", "M0 48V34Q50 6 100 34V48M25 37v-17M50 33v-13M75 37v-17M0 62V49Q50 20 100 49V62M25 51v-17M50 47v-14M75 51v-17");
  } else if (v.bridge === "ns") {
    ground += box("shade", 38, -1, 34, 84);
    stand += box("a", 32, -1, 36, 84) + line("planks", [8, 20, 32, 44, 56, 68].map((p) => `M32 ${p}h36`).join("")) + line("rails", "M32 -1V82M68 -1V82") + [2, 28, 54, 80].map((p) => box("s", 30, p - 12, 4, 14) + box("s", 66, p - 12, 4, 14)).join("");
  } else if (v.jetty) {
    const j = v.jetty;
    const deck = j & W ? [-1, 36, 48, 15] : j & E ? [53, 36, 48, 15] : j & N ? [40, -1, 20, 40] : [40, 46, 20, 37];
    stand += box("k", deck[0], deck[1] + 3, deck[2], deck[3] + 3) + box("a", ...deck);
    for (const [px, py] of [[deck[0] + 3, deck[1] + deck[3]], [deck[0] + deck[2] - 5, deck[1] + deck[3]]]) stand += box("s", px, py - 10, 4, 14);
    if (!v.boat) stand += line("k", j & S ? "M62 26h26l-6 9h-14Z" : "M56 62h28l-6 9h-16Z") + line("a", j & S ? "M62 26h26l-2 3h-22Z" : "M56 62h28l-2 3h-24Z");
  }
  if (v.boat) stand += line("k", "M26 52h46l-9 13h-28Z") + line("a", "M26 52h46l-2.5 4h-41Z") + line("pole", "M49 52V6") + poly("x", [51, 8], [51, 46], [74, 46]) + poly("a", [47, 14], [47, 46], [31, 46]);
  if (!v.boat && !v.bridge && v.v === 1) ground += dot("h", 30, 26, 10, 6) + dot("g", 66, 30, 8, 5) + dot("h", 72, 64, 9, 5) + dot("x", 30, 23, 3.5, 3);
  if (!v.boat && !v.bridge && v.v === 2) stand += [[30, 32], [62, 62]].map(([a, b]) => line("a", `M${a} ${b}q2 8 10 8h8q6 0 7 -9l-7 3h-10l1 -5a5 5 0 1 0 -9 3Z`) + poly("x", [a - 1, b - 5], [a - 6, b - 3], [a - 1, b - 2])).join("");
  return { ground, stand };
}

function garden(v) {
  let ground = box("q lawn", 4, 4, 92, 74, 5), stand = "";
  for (let n = 0; n < 9; n++) {
    const x = 16 + ((n * 37 + v.seed * 17) % 68), y = 18 + ((n * 23 + v.seed * 11) % 52);
    stand += line("stem", `M${x} ${y}v-7`) + dot(n % 3 ? "x" : "a", x, y - 8, 3.4);
  }
  stand += v.seed % 2 ? round(28, 46, 0.75) : pine(74, 50, 0.7);
  return { ground, stand };
}

/** The arch from a building to the one on its right. */
function arch(v, x1) {
  const far = 100 + (v.ek !== "house" ? 9 : v.en >= TALL ? 20 : 14), m = (x1 + far) / 2, half = m - x1, r = half - 3;
  return line("b", `M${x1} ${F - 45}H${far}V${F}h-3v-14a${r} ${r} 0 0 0 ${-2 * r} 0v14h-3Z`)
    + poly("r", [x1 - 2, F - 44], [m, F - 60], [far + 2, F - 44]) + box("s", x1 - 2, F - 45, far - x1 + 4, 4)
    + line("post", `M${m} ${F - 30}v5`) + box("bulb", m - 3, F - 25, 6, 8, 1);
}

/** Bunting between two points, hanging a little. */
const bunting = (x1, y1, x2, y2, sag = 12) => {
  const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + sag * 4 * t * (1 - t)];
  const flags = [0.12, 0.31, 0.5, 0.69, 0.88].map((t, n) => {
    const [x, y] = at(t);
    return poly(n % 2 ? "a" : "x", [x - 5, y], [x + 5, y], [x, y + 10]);
  });
  return line("string", `M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}`) + flags.join("");
};

/** Somebody, seen from far away. `n` picks the colour of the coat. */
const person = (x, y, n = 0) => line(`coat c${n % 3}`, `M${x} ${y}v-7`) + dot("k", x, y - 12.5, 2.9);

/** A playing field: lines on the ground, two goals, and people on the sides where houses or trees stand. */
function field(v) {
  let ground = box("turf", 4, 5, 92, 72, 4) + line("chalk", "M50 5V77M11 12H89V70H11ZM11 28h13v26H11M89 28H76v26h13") + dot("chalk", 50, 41, 12, 10);
  let stand = line("goal", "M13 30V16M13 53V39M13 16L13 39") + line("goal", "M87 30V16M87 53V39M87 16L87 39");
  if (v.v === 1) stand += dot("a", 58, 45, 3.4);
  if (v.v === 2) stand += dot("x", 40, 36, 3.4) + person(47, 40, 1);
  const crowd = v.crowd ?? 0;
  if (crowd & N) stand += bunting(14, -8, 86, -8, 7) + [22, 37, 52, 66, 80].map((x, n) => person(x, 12, n + v.seed)).join("");
  if (crowd & W) stand += [26, 43, 60].map((y, n) => person(5, y, n + v.seed)).join("");
  if (crowd & E) stand += [26, 43, 60].map((y, n) => person(95, y, n + 1 + v.seed)).join("");
  if (crowd & S) stand += [20, 36, 51, 67, 82].map((x, n) => person(x, 79, n + 2 + v.seed)).join("");
  return { ground, stand };
}

/** A workshop: saw-tooth roof, a wide door open on the bench, a chimney. */
function workshop(v) {
  const h = height(v.n) + 2, y = F - h, x0 = 9, x1 = 91, back = F - B;
  let out = box("b", 76, y - 50, 10, 34) + box("k", 74, y - 53, 14, 4);
  for (const x of [x0, x0 + 27.33, x0 + 54.66]) {
    const r = x + 27.34;
    out += poly("r", [x, y + 1], [x, y - 17], [x, y - 17 - back * 0.6], [r, y + 1 - back * 0.6], [r, y + 1]) + poly("w", [x, y + 1], [x, y - 17], [x + 8, y - 12], [x + 8, y + 1]) + poly("a", [x + 8, y + 1], [x + 8, y - 12], [r, y + 1]);
  }
  out += wall(x0, x1, y, F);
  if (v.n > 1) out += line("fold", `M${x0} ${y + 27}H${x1}`) + panes([24, 41, 59, 76], y + 8);
  out += box("k", 17, F - 27, 38, 27) + box("w", 20, F - 24, 32, 14) + box("t", 20, F - 11, 32, 4) + box("s", 23, F - 7, 3, 7) + box("s", 46, F - 7, 3, 7);
  out += doorway(72, 13, 21);
  // The sign over the door says which workshop it is: a saw, a brush, a pair of scissors' circles.
  if (v.v === 0) out += poly("x", [60, F - 33], [84, F - 33], [84, F - 28], [60, F - 25]);
  else if (v.v === 1) out += box("x", 61, F - 33, 15, 6, 1) + line("pole", `M76 ${F - 30}h9`);
  else out += dot("x", 66, F - 30, 4.4) + dot("x", 79, F - 30, 4.4);
  return { stand: out, tall: h + 14, x0, x1 };
}

/** A greenhouse: a glass house, with what grows inside showing through. */
function greenhouse(v) {
  const h = height(v.n), y = F - h, x0 = 10, x1 = 90, back = F - B, m = 50;
  let out = poly("glass2", [x0, y], [m, y - 24], [m, y - 24 - back], [x0, y - back]) + poly("glass2 deep", [x1, y], [m, y - 24], [m, y - 24 - back], [x1, y - back]);
  out += poly("glass", [x0, F], [x0, y], [m, y - 24], [x1, y], [x1, F]);
  const pots = [[22, 20], [36, 27], [64, 25], [78, 19]];
  for (const [x, tall] of pots) out += line("leafy", `M${x} ${F - 7}q-5 ${-tall / 2} 0 ${-tall}M${x} ${F - 7}q8 -5 9 -12M${x} ${F - 9}q-8 -4 -9 -12`) + box("s", x - 5, F - 9, 10, 9, 1);
  if (v.n > 1) out += [30, 50, 70].map((x) => line("leafy", `M${x} ${y + 22}v-17M${x} ${y + 14}q7 -2 8 -9M${x} ${y + 14}q-7 -2 -8 -9`)).join("") + line("frame", `M${x0} ${y + 24}H${x1}`);
  for (const [x, tall] of v.v === 1 ? pots : v.v === 2 ? pots.slice(1, 3) : []) out += dot("x", x, F - 8 - tall, 4);
  out += line("frame", `M${x0} ${F}V${y}L${m} ${y - 24}L${x1} ${y}V${F}ZM${x0} ${y}H${x1}M30 ${F}V${y - 12}M70 ${F}V${y - 12}M${m} ${y - 24}v${-back}M${x0} ${y}v${-back}l40 -24l40 24v${back}`);
  out += box("glow in", x0 + 3, y + 3, x1 - x0 - 6, h - 6);
  out += box("a", 43, F - 25, 14, 25) + box("glass2", 45.5, F - 22, 9, 14);
  return { stand: out, tall: h + 14, x0, x1 };
}

/** An arcade: a big sign on the front, lit day and night, and two machines in the window. */
function arcade(v) {
  const h = height(v.n) + 8, y = F - h, x0 = 9, x1 = 91;
  let out = flatRoof(x0, x1, y) + wall(x0, x1, y, F);
  if (v.n > 1) out += line("fold", `M${x0} ${y + 33}H${x1}`) + panes([20, 80], y + 14);
  // The sign stands on the roof: a screen with one of three games on it, and a frame of bulbs.
  const t = y - 26;
  out += box("k", 27, t, 46, 35, 5) + box("sign", 31, t + 4, 38, 27, 3);
  if (v.v === 0) out += line("pixel", `M38 ${t + 12}h5M40.5 ${t + 9.5}v5`) + box("x", 52, t + 9, 5, 5) + box("x", 60, t + 9, 5, 5) + box("x", 56, t + 19, 5, 5) + box("pix", 38, t + 21, 12, 4);
  else if (v.v === 1) out += poly("x", [50, t + 17.5], [41, t + 10], [37, t + 17.5], [41, t + 25]) + box("pix", 55, t + 15.5, 4, 4) + box("pix", 62, t + 15.5, 4, 4);
  else out += box("x", 36, t + 22, 5, 5) + box("x", 41, t + 17, 5, 10) + box("pix", 46, t + 22, 5, 5) + box("x", 54, t + 12, 10, 5) + box("pix", 54, t + 17, 5, 5);
  out += bulbs([[27, t], [42, t - 1], [58, t - 1], [73, t], [27, t + 18], [73, t + 18]], "bulb neon");
  for (const x of [20, 37]) out += box("k", x, F - 25, 13, 25, 2) + box("w", x + 2, F - 22, 9, 8) + dot("x", x + 6.5, F - 10, 1.8);
  out += doorway(69, 16, 23);
  return { stand: out, tall: h + 20, x0, x1 };
}

/** What a reaction shared by many kinds of piece adds to one of them. */
function extras(v, x1) {
  const { tags, seed } = v;
  let ground = "", stand = "";
  if (tags.includes("flowers") && v.k !== "greenhouse" && v.k !== "water") {
    for (let n = 0; n < 5; n++) {
      const x = 8 + ((n * 41 + seed * 19) % 84), y = v.k === "path" || v.k === "square" ? [12, 74, 70, 10, 76][n] : 77 + (n % 2) * 3;
      stand += line("stem", `M${x} ${y}v-6`) + dot(["x", "bloom", "a"][n % 3], x, y - 8, 3.3);
    }
  }
  if (tags.includes("flowers") && v.k === "water") ground += [[22, 22], [78, 26], [70, 64]].map(([x, y], n) => dot("h", x, y, 8, 4.5) + dot(n % 2 ? "bloom" : "x", x, y - 2, 3.2, 2.6)).join("");
  // The arcade's sign colours the ground around it, by day too.
  if (tags.includes("neon") && v.k !== "arcade") ground += dot("neon-pool", 50, 46, 47, 33);
  if (v.k === "path") {
    if (tags.includes("market")) {
      const stall = (x, y, on) => line("post", `M${x - 13} ${y}v-24M${x + 13} ${y}v-24`) + box("t", x - 14, y - 10, 28, 6) + dot("x", x - 7, y - 12, 3) + dot("h", x, y - 12, 3) + dot("bloom", x + 7, y - 12, 3)
        + [0, 1, 2, 3].map((k) => poly((k + on) % 2 ? "a" : "x", [x - 16 + k * 8, y - 24], [x - 14 + k * 7, y - 32], [x - 7 + k * 7, y - 32], [x - 8 + k * 8, y - 24])).join("");
      stand += v.join & (E | W) ? stall(seed % 2 ? 30 : 66, 76, seed) : stall(seed % 2 ? 20 : 80, 60, seed);
    }
    if (tags.includes("signs")) {
      if (seed % 2) stand += line("post", "M86 74v-22") + poly("x", [78, 52], [92, 52], [97, 57], [92, 62], [78, 62]);
      else stand += box("r", 8, 58, 22, 10, 1) + box("a", 10, 52, 8, 6) + box("x", 19, 50, 7, 8) + line("post", "M30 60h9") + dot("k", 13, 70, 4.5) + dot("k", 26, 70, 4.5);
    }
    if (tags.includes("ring")) {
      for (const [bit, across, d] of [[N, 1, "M44 43V0M56 43V0"], [S, 1, "M44 43V82M56 43V82"], [W, 0, "M50 37H0M50 49H0"], [E, 0, "M50 37H100M50 49H100"]]) if (v.join & bit) ground += line("tramway", d);
    }
  }
  if (v.k === "square" && tags.includes("fair")) stand += line("post", "M10 70V14M90 70V14") + bunting(10, 16, 90, 16, 12);
  if (x1 && tags.includes("fair")) stand += bunting(10, F - height(v.n) + 6, 90, F - height(v.n) + 6, 6);
  if (x1 && v.k === "house" && tags.includes("market")) for (let k = 0; k < 4; k++) stand += poly(k % 2 ? "a" : "x", [30 + k * 10, F - 23], [40 + k * 10, F - 23], [41 + k * 11 - 2, F - 15], [30 + k * 11 - 2, F - 15]);
  if (v.k === "water" && tags.includes("regatta") && !v.boat && !v.bridge && !v.jetty) {
    const x = 38 + (seed % 3) * 10, cls = ["x", "a", "bloom"][seed % 3];
    stand += line("k", `M${x - 14} 58h28l-5 8h-18Z`) + line("pole", `M${x} 58V26`) + poly(cls, [x + 2, 28], [x + 2, 54], [x + 16, 54]) + poly("b", [x - 2, 32], [x - 2, 54], [x - 11, 54]);
  }
  return { ground, stand };
}

/** The cabin in the middle of a big wood, with smoke. */
const cabin = () => gable(26, 74, 44, 17) + wall(26, 74, 44, F) + [52, 60, 68].map((y) => line("fold", `M26 ${y}H74`)).join("")
  + doorway(58, 11, 17) + box("w", 34, 54, 11, 9) + box("b", 60, 8, 8, 22) + line("steam smoke", "M64 3q-6 -8 0 -15t0 -15");

/** The tram of a ring road, which stands on one of its squares. */
export const tram = (across) => (across
  ? box("x", 20, 22, 60, 24, 5) + box("a", 20, 33, 60, 4) + [26, 39, 52, 65].map((x) => box("w", x, 25, 9, 8, 1)).join("") + dot("k", 32, 47, 4) + dot("k", 68, 47, 4) + line("post", "M50 22v-7M44 15h12")
  : box("x", 35, 10, 30, 38, 5) + box("a", 35, 33, 30, 4) + box("w", 39, 14, 22, 13, 2) + dot("bulb", 41, 42, 2.4) + dot("bulb", 59, 42, 2.4) + line("post", "M50 10V3M44 3h12"));

const PIECES = { house, tree, path, water, cafe, library, cinema, square, garden, field, workshop, greenhouse, arcade };

/** The three layers of one cell: what lies on the sheet, its shadow, and what stands up. */
export function piece(view) {
  if (!view) return { ground: "", shadow: "", stand: "" };
  const { ground = "", stand, tall = 0, x0, x1 } = PIECES[view.k](view);
  let up = stand, under = ground;
  if (tall && view.k !== "tree") {
    if (view.e === "arch") up += arch(view, x1);
    if (view.door & S) under += box("p", 31, F - 1, 38, 11.5);
    if (view.door & W) under += box("p", -0.5, 28, 40, 30);
    if (view.door & E) under += box("p", 60, 28, 40.5, 30);
    if (view.door) up += box("k", x1 - 14, F - 13, 8, 6, 1) + line("post", `M${x1 - 10} ${F + 2}v-9`); // a letter box
    if (view.tags.includes("garden")) for (const x of [x0 + 5, x1 - 5]) up += box("s", x - 5, F - 5, 10, 6, 1) + bulbs([[x - 3, F - 6], [x + 3, F - 7]], "x");
    if (view.tags.includes("clock") && view.k !== "library") up = pennant(x1 - 8, F - height(view.n)) + up;
  }
  const more = extras(view, tall && view.k !== "tree" ? x1 : 0);
  return { ground: under + more.ground, shadow: tall ? cast(x0, x1, tall) : "", stand: up + more.stand };
}
