// What the tower-duels Edge Function does, without Deno or HTTP (so it can be tested with Node):
// replays each round with the app's own rules, then saves it through the database functions only
// the service role may call (supabase/migrations/*_tower_duels.sql).
//
//   { "action": "begin", "rules": 1 }                          -> { seed, rules }
//   { "action": "create", "opponent": "<uuid>", "seed": 123, "rules": 1, "presses": [40, 95] }
//                                                              -> { id, score, height, perfects }
//   { "action": "open", "duel": "<uuid>", "rules": 1 }         -> { seed, rules, ghost, score_to_beat, play_before }
//   { "action": "play", "duel": "<uuid>", "presses": [41, 97] } -> { score, height, perfects, their_score, status }
//
// The app sends presses, never a score. `rules` is the app's RULES_VERSION: a round played with other
// rules than these would not replay the same.
//
// `db.rpc(name, args)` answers like supabase-js: { data, error }.

import { RULES_VERSION, simulate } from './logic.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_BODY = 4000;

export class DuelError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Database errors, as the app should see them. */
function dbError(error) {
  const known = {
    P0002: [404, 'not_found'],
    23505: [409, 'already'],
    54000: [429, 'too_many'],
    22023: [409, 'over'],
    '0A000': [409, 'rules'],
  };
  const [status, code] = known[error?.code] ?? [502, 'database'];
  return new DuelError(status, code, status === 502 ? 'The game server is having trouble.' : error.message);
}

async function call(db, name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw dbError(error);
  return data;
}

/** Refuses a round played with other rules than the ones this server replays. */
function checkRules(rules) {
  if (!Number.isInteger(rules) || rules < 1) throw new DuelError(400, 'bad_request', 'Which rules?');
  if (rules < RULES_VERSION) throw new DuelError(426, 'update', 'Update freetime to play this.');
  if (rules > RULES_VERSION) throw new DuelError(409, 'rules', 'Duels don’t know this version of the game yet. Try again later.');
}

function checkId(id, message) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new DuelError(400, 'bad_request', message);
}

/** The result of a round, computed here from its presses. The rules check the presses themselves. */
function replay(seed, presses) {
  try {
    const { score, height, perfects } = simulate(seed, presses);
    return { score, height, perfects };
  } catch {
    throw new DuelError(422, 'illegal', 'That round can’t be replayed, so it doesn’t count.');
  }
}

const saved = (presses, r) => ({ p_presses: presses, p_score: r.score, p_height: r.height, p_perfects: r.perfects });

export async function handle(db, userId, body) {
  if (!body || typeof body !== 'object') throw new DuelError(400, 'bad_request', 'Send a JSON body.');

  if (body.action === 'begin') {
    checkRules(body.rules);
    return call(db, 'tower_round_begin', { p_user: userId, p_rules: RULES_VERSION });
  }

  if (body.action === 'create') {
    checkRules(body.rules);
    checkId(body.opponent, 'Pick a friend to play with.');
    if (!Number.isInteger(body.seed) || body.seed < 0 || body.seed > 4294967295) throw new DuelError(400, 'bad_request', 'Which round?');
    const result = replay(body.seed, body.presses);
    const id = await call(db, 'tower_duel_create', {
      p_user: userId, p_opponent: body.opponent, p_seed: body.seed, p_rules: RULES_VERSION, ...saved(body.presses, result),
    });
    return { id, ...result };
  }

  if (body.action === 'open') {
    checkRules(body.rules);
    checkId(body.duel, 'Which duel?');
    return call(db, 'tower_duel_open', { p_user: userId, p_duel: body.duel, p_rules: RULES_VERSION });
  }

  if (body.action === 'play') {
    checkId(body.duel, 'Which duel?');
    const duel = await call(db, 'tower_duel_load', { p_user: userId, p_duel: body.duel });
    // The rules changed on the server between opening and playing.
    if (duel.rules !== RULES_VERSION) throw new DuelError(409, 'rules', 'This duel was made with other rules and can’t be played any more.');
    const result = replay(duel.seed, body.presses);
    return call(db, 'tower_duel_play', { p_user: userId, p_duel: body.duel, ...saved(body.presses, result) });
  }

  throw new DuelError(400, 'bad_request', 'Unknown action.');
}
