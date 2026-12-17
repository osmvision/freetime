// The rules of the paper town, alone: no imports, no clock, no luck, no DOM. The same presses give the same town.
// The only file that understands a town: Rust and the browser's storage keep its text without reading it.
//
// A sheet stores only what people placed. Everything the neighbours do (arches, lamps, bridges...) is worked out
// again from that by look(), so every reaction goes away with its cause and none is ever saved.
//
// Houses, trees, paths and water are free. A landmark takes one earned piece per floor, and remembers which: the
// tray is what was earned and isn't standing on a sheet, so putting a landmark away gives its pieces back by itself.
//
// In memory: a sheet is { w, h, cells }, a cell is null or { k: kind, n: floors, v: look, from: [pieces] }. Nothing
// here changes what it is given: every function returns a new town, or the same one when there was nothing to do.

/** The format of the saved file. Goes up by one for each change, with a step in UPGRADES. */
export const VERSION = 1;

/** The landmark each kind of activity gives (the ids of Category in core/src/model.rs). */
export const LANDMARKS = {
  food: 'cafe', learn: 'library', video: 'cinema', social: 'square',
  sport: 'field', create: 'workshop', chill: 'greenhouse', game: 'arcade',
};
export const FREE = ['house', 'tree', 'path', 'water'];
export const KINDS = [...FREE, ...Object.values(LANDMARKS)];
/** How far a piece builds up. After that, one more press changes its look instead. */
export const FLOORS = {
  house: 4, tree: 2, path: 1, water: 1,
  cafe: 2, library: 2, cinema: 2, square: 1, field: 1, workshop: 2, greenhouse: 2, arcade: 2,
};
export const LOOKS = 3;
export const TALL = 2;
export const REACTIONS = [
  'arch', 'terrace', 'tower', 'skybridge', 'lighthouse', 'garden', 'street',
  'tables', 'clock', 'premiere', 'lanterns', 'wood', 'bridge', 'lake',
  // The four newer landmarks.
  'crowd', 'signs', 'flowers', 'neon',
  // The big patterns: they need a plan.
  'market', 'ring', 'regatta', 'cabin', 'fair',
];

const BUILDINGS = new Set(['house', 'cafe', 'library', 'cinema', 'workshop', 'greenhouse', 'arcade']);
const WOOD = 3, GLADE = 6, CABIN = 9, LAKE = 3, REGATTA = 6, CLOCK = 2;
const MARKET_LENGTH = 5, MARKET_BUILDINGS = 4, FAIR = 3;
const GARDEN_MAX = 12;
const BRIDGE_MAX = 3;
export const N = 1, E = 2, S = 4, W = 8;
const SIDES = [[0, -1, N], [1, 0, E], [0, 1, S], [-1, 0, W]];

export const SHEETS_MAX = 12;
const SIDE_MIN = 3, SIDE_MAX = 24;
/** Only this many pieces, the newest, keep their title; fewer if the file would still be over SIZE_MAX. */
export const TITLED_MAX = 5000;
export const SIZE_MAX = 1_000_000;

// ---------------------------------------------------------------- one sheet

export function create(w, h) {
  return { w, h, cells: new Array(w * h).fill(null) };
}

function withCell(sheet, i, cell) {
  const cells = sheet.cells.slice();
  cells[i] = cell;
  return { w: sheet.w, h: sheet.h, cells };
}

/**
 * One press on a sheet: places a piece, builds it up, changes its look, or swaps it for another kind.
 * `piece` is the earned piece a landmark's new floor is made of. In a town, use place(), which takes it from the tray.
 */
export function press(sheet, i, kind, piece) {
  if (!KINDS.includes(kind) || !(i in sheet.cells)) return sheet;
  const c = sheet.cells[i];
  const made = (n, v, from = []) => (FREE.includes(kind) ? { k: kind, n, v } : { k: kind, n, v, from });
  if (c?.k !== kind) return withCell(sheet, i, made(1, 0, [piece]));
  if (c.n < FLOORS[kind]) return withCell(sheet, i, made(c.n + 1, c.v, [...(c.from ?? []), piece]));
  return withCell(sheet, i, made(c.n, (c.v + 1) % LOOKS, c.from));
}

export function remove(sheet, i) {
  return sheet.cells[i] ? withCell(sheet, i, null) : sheet;
}

/** For each cell of one kind, the list of cells joined to it (the same list for the whole group); null for the others. */
function groups(sheet, kind) {
  const { w, h, cells } = sheet;
  const out = new Array(cells.length).fill(null);
  for (let start = 0; start < cells.length; start++) {
    if (out[start] || !cells[start] || cells[start].k !== kind) continue;
    const group = [start];
    out[start] = group;
    for (let q = 0; q < group.length; q++) {
      const x = group[q] % w, y = (group[q] - x) / w;
      for (const [dx, dy] of SIDES) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || out[j]) continue;
        if (cells[j] && cells[j].k === kind) { out[j] = group; group.push(j); }
      }
    }
  }
  return out;
}

/** The cells closed in by buildings on every side, in pockets small enough to be a garden. */
function courtyards(sheet) {
  const { w, h, cells } = sheet;
  const seen = new Uint8Array(cells.length);
  const inside = new Uint8Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (seen[start] || (cells[start] && BUILDINGS.has(cells[start].k))) continue;
    const pocket = [start];
    let open = false;
    seen[start] = 1;
    for (let q = 0; q < pocket.length; q++) {
      const x = pocket[q] % w, y = (pocket[q] - x) / w;
      for (const [dx, dy] of SIDES) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) { open = true; continue; }
        if (seen[j] || (cells[j] && BUILDINGS.has(cells[j].k))) continue;
        seen[j] = 1;
        pocket.push(j);
      }
    }
    if (!open && pocket.length <= GARDEN_MAX) for (const j of pocket) inside[j] = 1;
  }
  return inside;
}

/** The cells reached from `starts` in at most `steps` steps, walking only on cells of one kind. */
function spread(sheet, starts, kind, steps) {
  const { w, h, cells } = sheet;
  const reached = new Uint8Array(cells.length);
  let edge = starts.filter((i) => cells[i] && cells[i].k === kind);
  for (const i of edge) reached[i] = 1;
  for (let step = 0; step < steps && edge.length; step++) {
    const next = [];
    for (const i of edge) {
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of SIDES) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || reached[j] || !cells[j] || cells[j].k !== kind) continue;
        reached[j] = 1;
        next.push(j);
      }
    }
    edge = next;
  }
  return reached;
}

/** The ring roads: path cells that go all the way round something. A solid block of paths goes round nothing. */
function ringRoads(sheet) {
  const { w, h, cells } = sheet;
  const isPath = (i) => cells[i]?.k === 'path';
  const roads = groups(sheet, 'path');
  const seen = new Uint8Array(cells.length);
  const ring = new Uint8Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (seen[start] || isPath(start)) continue;
    // Corners count too: a road that only touches itself by a corner isn't closed.
    const island = [start], shore = new Set();
    let open = false;
    seen[start] = 1;
    for (let q = 0; q < island.length; q++) {
      const x = island[q] % w, y = (island[q] - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) { open = true; continue; }
        if (isPath(j)) { shore.add(j); continue; }
        if (seen[j]) continue;
        seen[j] = 1;
        island.push(j);
      }
    }
    if (open) continue;
    // `start` is the island's first cell, so the road above it is the one that goes round. Paths of
    // their own inside the island aren't part of it.
    for (const j of shore) if (roads[j] === roads[start - w]) ring[j] = 1;
  }
  return ring;
}

/** The market streets: straight streets with enough buildings on them, with those buildings. */
function marketStreets(sheet) {
  const { w, h, cells } = sheet;
  const market = new Uint8Array(cells.length);
  const walk = (length, lanes, step, side) => {
    for (let lane = 0; lane < lanes; lane++) {
      for (let a = 0; a < length; a++) {
        const cell = (t) => lane * side + t * step;
        if (cells[cell(a)]?.k !== 'path') continue;
        let b = a;
        while (b + 1 < length && cells[cell(b + 1)]?.k === 'path') b++;
        const street = [], shops = [];
        for (let t = a; t <= b; t++) {
          street.push(cell(t));
          if (lane > 0) shops.push(cell(t) - side);
          if (lane < lanes - 1) shops.push(cell(t) + side);
        }
        const built = shops.filter((i) => cells[i] && BUILDINGS.has(cells[i].k));
        if (street.length >= MARKET_LENGTH && built.length >= MARKET_BUILDINGS) for (const i of [...street, ...built]) market[i] = 1;
        a = b;
      }
    }
  };
  walk(w, h, 1, w);
  walk(h, w, w, 1);
  return market;
}

/** The fairs: squares (joined ones count as one) that touch enough different landmarks, with those landmarks. */
function fairs(sheet) {
  const { w, h, cells } = sheet;
  const fair = new Uint8Array(cells.length);
  for (const square of new Set(groups(sheet, 'square'))) {
    if (!square) continue;
    const touched = new Set();
    for (const i of square) {
      const x = i % w, y = (i - x) / w;
      for (const [dx, dy] of SIDES) {
        const nx = x + dx, ny = y + dy, c = nx < 0 || ny < 0 || nx >= w || ny >= h ? null : cells[ny * w + nx];
        if (c && c.k !== 'square' && !FREE.includes(c.k)) touched.add(ny * w + nx);
      }
    }
    if (new Set([...touched].map((i) => cells[i].k)).size >= FAIR) for (const i of [...square, ...touched]) fair[i] = 1;
  }
  return fair;
}

/** The cell of a group with the most neighbours of its own kind: where the deer, the cabin or the boat goes. */
function heart(group, w) {
  const members = new Set(group);
  let best = -1, bestScore = -1;
  for (const i of group.slice().sort((a, b) => a - b)) {
    const x = i % w;
    const score = (x > 0 && members.has(i - 1)) + (x < w - 1 && members.has(i + 1))
      + members.has(i - w) + members.has(i + w);
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}

/**
 * What every cell looks like: null, or { k, n, v, seed, join, tags, ... }.
 * `join`: the sides it is connected to. `tags`: the reactions it takes part in.
 */
export function look(sheet) {
  const { w, h, cells } = sheet;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : cells[y * w + x]);
  const is = (c, kind) => !!c && c.k === kind;
  const built = (c) => !!c && BUILDINGS.has(c.k);
  const trees = groups(sheet, 'tree');
  const lakes = groups(sheet, 'water');
  const inside = courtyards(sheet);
  const market = marketStreets(sheet);
  const ring = ringRoads(sheet);
  const fair = fairs(sheet);

  const wet = (x, y) => SIDES.some(([dx, dy]) => is(at(x + dx, y + dy), 'water'));
  const lighthouse = (x, y) => is(at(x, y), 'house') && at(x, y).n >= TALL && wet(x, y);
  const low = (x, y) => is(at(x, y), 'house') && at(x, y).n < TALL;
  const rowOfLow = (x, y) => {
    let a = x, b = x;
    while (low(a - 1, y)) a--;
    while (low(b + 1, y)) b++;
    return b - a + 1;
  };
  // How the building at (x, y) holds on to the one on its right.
  const link = (x, y) => {
    const a = at(x, y), b = at(x + 1, y);
    if (!built(a) || !built(b)) return '';
    if (a.k !== 'house' || b.k !== 'house') return 'arch';
    if (low(x, y) && low(x + 1, y)) return rowOfLow(x, y) >= 3 ? 'terrace' : 'arch';
    if (a.n >= TALL && b.n >= TALL && !lighthouse(x, y) && !lighthouse(x + 1, y)) return 'skybridge';
    return 'arch';
  };
  // Water between two paths, in a straight line.
  const crossing = (x, y, dx, dy) => {
    let a = 1, b = 1;
    while (a <= BRIDGE_MAX && is(at(x - dx * a, y - dy * a), 'water')) a++;
    while (b <= BRIDGE_MAX && is(at(x + dx * b, y + dy * b), 'water')) b++;
    return a + b - 1 <= BRIDGE_MAX && is(at(x - dx * a, y - dy * a), 'path') && is(at(x + dx * b, y + dy * b), 'path');
  };
  const bridge = (x, y) => (!is(at(x, y), 'water') ? '' : crossing(x, y, 1, 0) ? 'ew' : crossing(x, y, 0, 1) ? 'ns' : '');

  // Reactions that travel: lamps and the carpet along a path, tables across a square, flags around a clock.
  const beside = (kind) => cells.flatMap((c, i) => {
    if (!is(c, kind)) return [];
    const x = i % w, y = (i - x) / w;
    return SIDES.filter(([dx, dy]) => at(x + dx, y + dy)).map(([dx, dy]) => (y + dy) * w + x + dx);
  });
  const between = cells.map((c, i) => i).filter((i) => {
    const x = i % w, y = (i - x) / w;
    return SIDES.filter(([dx, dy]) => built(at(x + dx, y + dy))).length >= 2;
  });
  const lit = spread(sheet, between, 'path', 4);
  const carpet = spread(sheet, beside('cinema'), 'path', 1);
  const lanterns = spread(sheet, cells.flatMap((c, i) => (built(c) ? [i - 1, i + 1, i - w, i + w].filter((j) => (
    is(cells[j], 'tree') && Math.abs((j % w) - (i % w)) <= 1)) : [])), 'tree', 1);
  const screen = spread(sheet, beside('cinema'), 'square', 1);
  const tables = spread(sheet, beside('cafe'), 'square', 2);
  const signs = spread(sheet, beside('workshop'), 'path', 2);
  const near8 = (i) => {
    const x = i % w, y = (i - x) / w, out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && at(x + dx, y + dy)) out.push((y + dy) * w + x + dx);
    }
    return out;
  };
  const around8 = (i) => near8(i).filter((j) => built(cells[j]));
  const gardens = new Set();
  inside.forEach((on, i) => {
    if (!on) return;
    const x = i % w, y = (i - x) / w;
    for (const [dx, dy] of SIDES) if (built(at(x + dx, y + dy))) gardens.add((y + dy) * w + x + dx);
  });
  const flags = new Uint8Array(cells.length);
  cells.forEach((c, i) => {
    const near = is(c, 'library') ? around8(i) : [];
    if (near.length >= CLOCK) for (const j of near) flags[j] = 1;
  });

  // Flowers from a greenhouse and the light of an arcade's sign reach every piece around them, corners included.
  const allAround = (kind) => new Set(cells.flatMap((c, i) => (is(c, kind) ? near8(i) : [])));
  const flowers = allAround('greenhouse');
  const glow = allAround('arcade');
  // The lakes big enough for a regatta, once a lighthouse stands beside them.
  const regattas = new Set(lakes.filter((lake, i) => lake?.length >= REGATTA && SIDES.some(([dx, dy]) => {
    const x = i % w;
    return lighthouse(x + dx, (i - x) / w + dy);
  })));

  return cells.map((c, i) => {
    const x = i % w, y = (i - x) / w;
    const seed = (x * 7 + y * 13 + x * y) % 12;
    if (!c) return inside[i] ? { k: 'garden', n: 1, v: 0, seed, join: 0, tags: ['garden'] } : null;
    const view = { k: c.k, n: c.n, v: c.v, seed, join: 0, tags: [] };
    const around = SIDES.map(([dx, dy]) => at(x + dx, y + dy));
    const [up, right, down, left] = around;
    const join = (test) => SIDES.reduce((sum, [dx, dy, bit], s) => sum + (test(around[s], x + dx, y + dy) ? bit : 0), 0);
    const tag = (name) => { if (!view.tags.includes(name)) view.tags.push(name); };

    if (flowers.has(i)) tag('flowers');
    if (glow.has(i)) tag('neon');
    if (market[i]) tag('market');
    if (fair[i]) tag('fair');

    if (built(c)) {
      // The path comes to the door; a tree next door holds the other end of a string of lanterns.
      view.door = join((o) => is(o, 'path'));
      view.trees = join((o) => is(o, 'tree'));
      if (view.trees) tag('lanterns');
      if (flags[i]) tag('clock');
      if (gardens.has(i)) tag('garden');
      view.e = link(x, y);
      view.w = link(x - 1, y);
      if (view.e) { view.en = right.n; view.ek = right.k; tag(view.e); }
      if (view.w) tag(view.w);
    }

    if (c.k === 'house') {
      view.join = join((o) => is(o, 'house'));
      if (is(up, 'house') || is(down, 'house')) tag('arch');
      if (c.n >= 2) tag('tower');
      if (lighthouse(x, y)) {
        tag('lighthouse');
        if (SIDES.some(([dx, dy]) => is(at(x + dx, y + dy), 'water') && regattas.has(lakes[(y + dy) * w + x + dx]))) tag('regatta');
      }
      if (around.some((o) => is(o, 'field'))) tag('crowd');
    } else if (c.k === 'tree') {
      if (trees[i].length >= WOOD) tag('wood');
      if (trees[i].length >= GLADE && heart(trees[i], w) === i) {
        if (trees[i].length >= CABIN) { view.cabin = true; tag('cabin'); } else view.deer = true;
      }
      if (around.some((o) => is(o, 'field'))) tag('crowd');
      if (inside[i]) tag('garden');
      view.lines = join((o) => built(o));
      if (lanterns[i]) tag('lanterns');
    } else if (c.k === 'path') {
      view.join = join((o, ox, oy) => is(o, 'path') || is(o, 'square') || is(o, 'field') || built(o)
        || (bridge(ox, oy) === (oy === y ? 'ew' : 'ns')));
      view.bench = join((o) => is(o, 'tree'));
      view.round = around.filter((o) => is(o, 'path')).length >= 3;
      if (lit[i]) tag('street');
      if (ring[i]) tag('ring');
      if (signs[i]) tag('signs');
      if (around.some((o) => is(o, 'cafe'))) tag('tables');
      if (carpet[i]) { tag('premiere'); view.carpet = join((o) => is(o, 'cinema')); }
    } else if (c.k === 'water') {
      view.join = join((o) => is(o, 'water'));
      if (inside[i] && lakes[i].length === 1) tag('garden');
      view.bridge = bridge(x, y);
      if (view.bridge) tag('bridge');
      else if (around.some((o) => is(o, 'path'))) {
        view.jetty = join((o) => is(o, 'path'));
        tag('bridge');
      }
      if (regattas.has(lakes[i])) tag('regatta');
      if (lakes[i].length >= LAKE) {
        tag('lake');
        if (heart(lakes[i], w) === i && !view.bridge) view.boat = true;
      }
    } else if (c.k === 'square') {
      view.join = join((o) => is(o, 'square'));
      if (tables[i]) tag('tables');
      if (screen[i]) tag('premiere');
    } else if (c.k === 'library') {
      if (around8(i).length >= CLOCK) { tag('clock'); view.clock = true; }
    } else if (c.k === 'cafe') {
      if (around.some((o) => is(o, 'square') || is(o, 'path'))) tag('tables');
    } else if (c.k === 'cinema') {
      if (around.some((o) => is(o, 'square') || is(o, 'path'))) tag('premiere');
    } else if (c.k === 'field') {
      // Which sides the spectators stand on.
      view.crowd = join((o) => is(o, 'house') || is(o, 'tree'));
      if (view.crowd) tag('crowd');
    } else if (c.k === 'workshop') {
      if (around.some((o) => is(o, 'path'))) tag('signs');
    } else if (c.k === 'greenhouse') {
      if (near8(i).length) tag('flowers');
    } else if (c.k === 'arcade') {
      if (near8(i).length) tag('neon');
    }
    return view;
  });
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The cells that look different between two looks, nearest to `from` first, with the reactions each one gained. */
export function changes(before, after, w, from) {
  const fx = from % w, fy = (from - fx) / w;
  const out = [];
  for (let i = 0; i < after.length; i++) {
    if (same(before[i], after[i])) continue;
    const x = i % w, y = (i - x) / w;
    const had = before[i] ? before[i].tags : [];
    out.push({
      i,
      distance: Math.abs(x - fx) + Math.abs(y - fy),
      gained: after[i] ? after[i].tags.filter((t) => !had.includes(t)) : [],
    });
  }
  return out.sort((a, b) => a.distance - b.distance || a.i - b.i);
}

// ---------------------------------------------------------------- the town

// A town: { earned: [{ id, ts, kind, title, day }], found: [reactions seen], sheets, dayOne }. `dayOne` is true once
// the activities from before the town have given their pieces, which happens once.

/** An empty town with one sheet. */
export function newTown(w, h) {
  return { earned: [], found: [], sheets: [create(w, h)], dayOne: false };
}

/** The name of an earned piece: the same activity at the same time is the same piece, wherever it comes from. */
export const pieceKey = (piece) => `${piece.id}|${piece.ts}`;

/**
 * Adds what the history gives (earned() in core/src/town.rs). It only ever grows: nothing is taken back when an
 * answer changes or when the history forgets. The day is checked here too, since an earlier activity of the same
 * day may be confirmed after a later one gave its piece.
 */
export function addEarned(town, pieces) {
  if (town.newer) return town;
  const keys = new Set(town.earned.map(pieceKey));
  const days = new Set(town.earned.map((p) => `${p.id}|${p.day}`));
  const added = [];
  for (const { id, ts, kind, title, day } of pieces) {
    const piece = { id, ts, kind, title, day };
    if (!goodPiece(piece) || keys.has(pieceKey(piece)) || days.has(`${id}|${day}`)) continue;
    keys.add(pieceKey(piece));
    days.add(`${id}|${day}`);
    added.push(piece);
  }
  return added.length || !town.dayOne ? { ...town, earned: [...town.earned, ...added], dayOne: true } : town;
}

/** What waits in the tray: for each landmark, its earned pieces that aren't on a sheet, newest first. */
export function tray(town) {
  const placed = new Set(town.sheets.flatMap((s) => s.cells.flatMap((c) => c?.from ?? [])));
  const waiting = Object.fromEntries(Object.values(LANDMARKS).map((k) => [k, []]));
  for (const p of town.earned) if (!placed.has(pieceKey(p))) waiting[LANDMARKS[p.kind]].push(p);
  for (const list of Object.values(waiting)) list.sort((a, b) => b.ts - a.ts);
  return waiting;
}

const withSheet = (town, s, sheet) => (
  sheet === town.sheets[s] ? town : { ...town, sheets: town.sheets.map((old, j) => (j === s ? sheet : old)) });

/**
 * One press in a town, on cell `i` of sheet `s`. A landmark's new floor takes the newest piece of the tray, or the
 * one named by `key`; with none waiting, nothing happens and the same town comes back.
 */
export function place(town, s, i, kind, key) {
  const sheet = town.sheets[s];
  if (town.newer || !sheet || !KINDS.includes(kind)) return town;
  const c = sheet.cells[i];
  const changesLook = c?.k === kind && c.n >= FLOORS[kind];
  if (FREE.includes(kind) || changesLook) return withSheet(town, s, press(sheet, i, kind));
  const waiting = tray(town)[kind];
  const piece = key ? waiting.find((p) => pieceKey(p) === key) : waiting[0];
  return piece ? withSheet(town, s, press(sheet, i, kind, pieceKey(piece))) : town;
}

/** Puts a piece away. A landmark gives every floor back to the tray. */
export function putAway(town, s, i) {
  return town.newer || !town.sheets[s] ? town : withSheet(town, s, remove(town.sheets[s], i));
}

/**
 * Puts squares back as they were, for Undo: `was` is a list of [cell, what stood there]. Only those squares change, so
 * it never undoes what another window did elsewhere. A landmark whose piece stands somewhere else by now stays away.
 */
export function putBack(town, s, was) {
  if (town.newer || !town.sheets[s]) return town;
  const back = new Map(was.filter(([i]) => i in town.sheets[s].cells));
  if (!back.size) return town;
  const { w, h } = town.sheets[s];
  const cells = town.sheets[s].cells.map((c, i) => (back.has(i) ? null : c));
  const kinds = new Map(town.earned.map((p) => [pieceKey(p), LANDMARKS[p.kind]]));
  for (const sheet of [...town.sheets.filter((_, j) => j !== s), { cells }]) {
    for (const c of sheet.cells) for (const key of c?.from ?? []) kinds.delete(key);
  }
  for (const [i, cell] of back) {
    if (cell?.from && !cell.from.every((key) => kinds.get(key) === cell.k)) continue;
    for (const key of cell?.from ?? []) kinds.delete(key);
    cells[i] = cell;
  }
  return withSheet(town, s, { w, h, cells });
}

/** Remembers the reactions seen. `names`: the `gained` of changes(). */
export function addFound(town, names) {
  const fresh = [...new Set(names)].filter((r) => REACTIONS.includes(r) && !town.found.includes(r));
  return town.newer || !fresh.length ? town : { ...town, found: [...town.found, ...fresh] };
}

// ---------------------------------------------------------------- the file

/** The text to keep. A town from a newer freetime is never written: that would lose what this one can't read. */
export function save(town) {
  if (town.newer) throw new Error('This town was made by a newer freetime.');
  const sheets = town.sheets.map(({ w, h, cells }) => (
    { w, h, cells: cells.map((c) => (!c ? 0 : c.from ? [c.k, c.n, c.v, c.from] : [c.k, c.n, c.v])) }));
  const age = town.earned.map((p) => p.ts).sort((a, b) => b - a);
  const write = (titled) => JSON.stringify({
    version: VERSION,
    dayOne: town.dayOne,
    // The id, the time and the day always stay: they are what stops a piece from being given twice.
    earned: town.earned.map(({ id, ts, kind, title, day }) => (
      title && (titled >= age.length || ts > age[titled]) ? { id, ts, kind, title, day } : { id, ts, kind, day })),
    found: town.found,
    sheets,
  });
  let titled = TITLED_MAX;
  let text = write(titled);
  while (titled > 0 && new TextEncoder().encode(text).length > SIZE_MAX) text = write(titled -= 500);
  return text;
}

/**
 * One step for each change of the format: UPGRADES[1] turns a version 1 file into a version 2 one. They work on the
 * parsed JSON and change it as they like. None yet.
 */
export const UPGRADES = {};

/** Brings a parsed file to version `to`, one step at a time. Null when a step is missing. */
export function upgrade(raw, steps = UPGRADES, to = VERSION) {
  let file = raw;
  while (file.version < to) {
    const step = Object.hasOwn(steps, file.version) ? steps[file.version] : null;
    if (!step) return null;
    file = { ...step(file), version: file.version + 1 };
  }
  return file;
}

/**
 * Reads a saved town: { state, town }.
 * - 'ok': a town, brought to this version if it was older.
 * - 'newer': from a newer freetime. A town to look at (`newer: true`): nothing here changes it, and save() refuses.
 *   What this version doesn't know is left out, and the town is null if nothing in it could be understood.
 * - 'damaged': anything unexpected, with a null town, rather than a town with a piece missing.
 */
export function load(text) {
  const damaged = { state: 'damaged', town: null };
  let raw;
  try { raw = JSON.parse(text); } catch { return damaged; }
  if (!raw || !Number.isInteger(raw.version) || raw.version < 1) return damaged;
  if (raw.version > VERSION) return { state: 'newer', town: lookAt(raw) };
  const file = upgrade(raw);
  const town = file && read(file);
  return town ? { state: 'ok', town } : damaged;
}

const within = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function goodPiece(p) {
  return !!p && typeof p.id === 'string' && p.id !== '' && Number.isSafeInteger(p.ts) && Object.hasOwn(LANDMARKS, p.kind)
    && (p.title === undefined || typeof p.title === 'string') && /^\d{4}-\d\d-\d\d$/.test(p.day);
}

/** One saved cell: null for an empty one, undefined for one that isn't right. */
function readCell(c) {
  if (c === 0) return null;
  if (!Array.isArray(c) || !KINDS.includes(c[0])) return undefined;
  const [k, n, v, from] = c;
  if (!within(n, 1, FLOORS[k]) || !within(v, 0, LOOKS - 1)) return undefined;
  if (FREE.includes(k)) return from === undefined ? { k, n, v } : undefined;
  // One piece for each floor.
  return Array.isArray(from) && from.length === n && from.every((p) => typeof p === 'string') ? { k, n, v, from } : undefined;
}

const goodSheet = (s) => !!s && within(s.w, SIDE_MIN, SIDE_MAX) && within(s.h, SIDE_MIN, SIDE_MAX)
  && Array.isArray(s.cells) && s.cells.length === s.w * s.h;

function read(file) {
  const { earned, found, sheets, dayOne } = file;
  if (!Array.isArray(earned) || !earned.every(goodPiece) || typeof dayOne !== 'boolean') return null;
  if (!Array.isArray(found)) return null;
  if (!Array.isArray(sheets) || !within(sheets.length, 1, SHEETS_MAX) || !sheets.every(goodSheet)) return null;
  const kinds = new Map(earned.map((p) => [pieceKey(p), LANDMARKS[p.kind]]));
  if (kinds.size !== earned.length) return null;
  // A reaction that no longer exists is only forgotten: no reason to refuse a whole town.
  const town = { earned, found: found.filter((r) => REACTIONS.includes(r)), sheets: [], dayOne };
  for (const { w, h, cells } of sheets) {
    const sheet = { w, h, cells: cells.map(readCell) };
    for (const c of sheet.cells) {
      if (c === undefined) return null;
      // Every piece on a sheet was earned, is of the right kind, and stands in one place only.
      for (const key of c?.from ?? []) {
        if (kinds.get(key) !== c.k) return null;
        kinds.delete(key);
      }
    }
    town.sheets.push(sheet);
  }
  return town;
}

/** A sheet as other people may see it: what stands where, never what each piece was earned with. */
export const outline = ({ w, h, cells }) => ({ w, h, cells: cells.map((c) => (c ? [c.k, c.n, c.v] : 0)) });

/** The sheet of an outline from the server, or null. A piece this version doesn't know is left out. */
export function fromOutline(raw) {
  if (!goodSheet(raw)) return null;
  const cell = (c) => (Array.isArray(c) && KINDS.includes(c[0]) && within(c[1], 1, FLOORS[c[0]]) && within(c[2], 0, LOOKS - 1)
    ? { k: c[0], n: c[1], v: c[2] } : null);
  return { w: raw.w, h: raw.h, cells: raw.cells.map(cell) };
}

function lookAt(raw) {
  const sheets = (Array.isArray(raw.sheets) ? raw.sheets : []).filter(goodSheet)
    .map(({ w, h, cells }) => ({ w, h, cells: cells.map((c) => readCell(c) ?? null) }));
  if (!sheets.length) return null;
  const list = (v, good) => (Array.isArray(v) ? v.filter(good) : []);
  return {
    earned: list(raw.earned, goodPiece), found: list(raw.found, (r) => REACTIONS.includes(r)), sheets, dayOne: true, newer: true,
  };
}
