// Browser transport. Each device owns its local state. The Rust web engine is
// stateless and authenticates account calls using this browser's access token.
const STORE = 'freetime.web.v1';
const KEY_STORE = 'freetime.web.keys';
// The paper town stays in this browser. Never move it under STORE: all of that is posted with every call.
const TOWN_STORE = 'freetime.web.town.v1';
const TOWN_BACKUP = `${TOWN_STORE}.bak`;
const TOWN_DAMAGED = `${TOWN_STORE}.damaged`;
const listeners = new Map();
const controllers = new Map();
let memory = {};
let auth;
let ready;
let channel;
let towerChannel;
let queue = Promise.resolve();
let refreshGeneration = 0;
let refreshTask;
let refreshKey;
let refreshedAt = 0;
let lastOnlineStatus;

function read() {
  try { return JSON.parse(localStorage.getItem(STORE) || 'null') ?? memory; }
  catch { return memory; }
}

function save(patch) {
  memory = { ...read(), ...patch };
  localStorage.setItem(STORE, JSON.stringify(memory));
}

function keys() {
  try { return JSON.parse(sessionStorage.getItem(KEY_STORE) || '{}'); }
  catch { return {}; }
}

function emit(name, payload) {
  for (const listener of listeners.get(name) ?? []) listener(payload);
}

const notifyInvites = () => read().config?.notify_invites !== false;

export function listen(name, callback) {
  if (!listeners.has(name)) listeners.set(name, new Set());
  listeners.get(name).add(callback);
  return () => listeners.get(name)?.delete(callback);
}

async function initialize() {
  const config = await fetch('/api/config').then((r) => {
    if (!r.ok) throw new Error('The web server is unavailable. Reload to reconnect.');
    return r.json();
  });
  const { createClient } = await import('/web-auth.js');
  auth = createClient(config.url, config.key, {
    auth: { flowType: 'pkce', detectSessionInUrl: true, autoRefreshToken: true, persistSession: true },
  });
  auth.auth.onAuthStateChange((event, session) => {
    // Supabase's auth callback must finish before calling other client methods.
    setTimeout(() => connectRealtime(session), 0);
  });
  const { error } = await auth.auth.getSession();
  if (error) throw new Error(error.message);
  if (new URL(location.href).searchParams.has('code')) history.replaceState(null, '', '/');
}

/**
 * Tower duels, on a channel of their own and only where the server has them: a channel that names a
 * table the server doesn't have gets nothing at all, and messages must not depend on that.
 */
async function followTowerDuels(me, main, invite) {
  const { value } = await rpc('tower_duels', {}, undefined, false);
  // Signed out, or connected again, in the meantime.
  if (!value.supported || channel !== main) return;
  towerChannel = auth.channel(`freetime-tower-${me}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tower_duels' }, (change) => {
      invite('tower', change, (row) => row.opponent === me && row.status === 'open');
      // They answered. The one who answers already sees the result.
      if (change.eventType === 'UPDATE' && change.new.status === 'done' && change.new.challenger === me && notifyInvites()) {
        emit('game-invite-new', { kind: 'tower-done', id: String(change.new.id) });
      }
      emit('tower-duels-changed', null);
    })
    .subscribe();
}

async function connectRealtime(session) {
  if (towerChannel) { const old = towerChannel; towerChannel = null; await auth.removeChannel(old); }
  if (channel) { await auth.removeChannel(channel); channel = null; }
  emit('live-status', false);
  if (!session) return;
  const me = session.user.id;
  const invite = (kind, { eventType, new: row }, incoming) => {
    if (eventType === 'INSERT' && incoming(row) && notifyInvites()) {
      emit('game-invite-new', { kind, id: String(row.id) });
    }
  };
  channel = auth.channel(`freetime-${me}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: message }) => {
      emit('message-new', { message, mine: message.sender === session.user.id });
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, ({ new: message }) => {
      emit('message-changed', { message, mine: message.sender === session.user.id });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'invites' }, (change) => {
      invite('pick', change, (row) => row.to_user === me && row.status === 'pending' && row.category === 'game');
      emit('invites-changed', null);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'duels' }, (change) => {
      invite('duel', change, (row) => row.opponent === me && row.status === 'open');
      emit('duels-changed', null);
      if (change.eventType === 'UPDATE' && change.new.status === 'done') emit('game-ranking-changed', 'quiz-duel');
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, (change) => {
      invite('match', change, (row) => row.player_b === me && row.status === 'active');
      emit('matches-changed', null);
      if (change.eventType === 'UPDATE' && change.new.status === 'done') emit('game-ranking-changed', change.new.game);
    })
    .subscribe((status) => emit('live-status', status === 'SUBSCRIBED'));
  followTowerDuels(me, channel, invite).catch(() => {}); // the list still refreshes when it's opened
}

async function session() {
  const { data, error } = await auth.auth.getSession();
  if (error) throw new Error(error.message);
  return data.session;
}

// The server never keeps what it receives, and still only gets what a command uses. Commands missing here get the whole
// saved state: one that changes it must never work from a part of it.
const STATE_FOR = { ranked_overview: ['history', 'quiz'], sync_points: ['history', 'quiz'], assistant_status: ['config'] };
for (const cmd of ['player_card', 'visit_town', 'share_town', 'friend_feed', 'feed_options', 'share_post', 'post_activity', 'delete_post',
  'toggle_reaction', 'together_streaks', 'set_global_ranking', 'get_account', 'save_profile', 'profile_photos', 'reset_friend_tag',
  'export_my_data', 'delete_my_account', 'report_post', 'reported_posts', 'decide_reported_post', 'reported_people',
  'decide_reported_person', 'my_notices', 'notices_seen', 'report_user', 'support_tickets', 'support_ticket_photos',
  'update_support_ticket', 'social_overview', 'friend_request', 'accept_friend', 'unfriend', 'block_user', 'open_chat', 'friend_groups',
  'manage_friend_group', 'chat_messages', 'send_message', 'changed_messages', 'react_to_message', 'edit_message', 'my_surprise',
  'surprise_seen', 'mark_read', 'set_free', 'get_invites', 'send_invites', 'answer_invite', 'cancel_invite', 'meet_people',
  'request_friend', 'my_duels', 'create_duel', 'duel_questions', 'play_duel', 'drop_duel', 'tower_duels', 'start_tower_round',
  'create_tower_duel', 'open_tower_duel', 'play_tower_duel', 'drop_tower_duel', 'tower_duel_runs', 'game_action', 'my_matches',
  'game_leaderboard', 'leave_match', 'match_here', 'head_to_head', 'share_daily_result', 'stop_sharing_daily_results',
  'friends_daily_results', 'create_evening', 'answer_evening', 'settle_evening', 'cancel_evening', 'my_evenings', 'preferences_status',
  'forget_preferences', 'hide_match', 'hide_finished_matches', 'send_support_ticket', 'support_is_admin', 'search_cities',
  'assistant_models', 'assistant_stop']) STATE_FOR[cmd] = [];
const KEY_FOR = { refresh: 'youtube', steam_import: 'steam', assistant_send: 'mistral' };

function stateFor(cmd) {
  const state = read();
  return STATE_FOR[cmd] ? Object.fromEntries(STATE_FOR[cmd].filter((k) => k in state).map((k) => [k, state[k]])) : state;
}

/** The key a command uses, and only the names of the others: Settings says which ones are set. */
function keysFor(cmd) {
  const saved = keys();
  const set = Object.keys(saved).filter((name) => saved[name]);
  const name = KEY_FOR[cmd];
  return name && saved[name] ? { set, [name]: saved[name] } : { set };
}

async function rpc(cmd, args = {}, signal, applyPatch = true) {
  const current = await session();
  const headers = { 'Content-Type': 'application/json' };
  if (current) headers.Authorization = `Bearer ${current.access_token}`;
  const response = await fetch('/api/invoke', {
    method: 'POST', headers, signal,
    body: JSON.stringify({ cmd, args, state: stateFor(cmd), keys: keysFor(cmd) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed. Try again.');
  if (!applyPatch) return result;
  if (result.patch && Object.keys(result.patch).length) save(result.patch);
  return result.value;
}

function serialized(work) {
  const run = () => navigator.locks ? navigator.locks.request(STORE, work) : work();
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

function download(value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `freetime-export-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return link.download;
}

const MUTATIONS = new Set(['pick', 'pass_idea', 'hide_idea', 'unhide_idea', 'add_my_idea', 'remove_my_idea', 'rate', 'stamp_pick', 'finish_quiz', 'finish_puzzle', 'save_settings', 'set_city', 'set_lang', 'finish_welcome',
  'my_friend_code', 'add_friend', 'remove_friend', 'steam_import', 'steam_forget', 'set_share_library', 'set_notify_messages', 'set_notify_invites',
  'not_now', 'load_preferences']);

/** The town's "file": the same promises as core/src/town.rs. None of it needs the server, or waits for it. */
const TOWN = {
  read_town: () => ({ town: localStorage.getItem(TOWN_STORE), backup: localStorage.getItem(TOWN_BACKUP) }),
  write_town({ base, text }) {
    JSON.parse(text); // throws rather than keep half a town
    const last = localStorage.getItem(TOWN_STORE);
    if (last !== base) return false;
    if (last !== null && !whole(last)) TOWN.set_town_aside({ text: last });
    else if (last !== null) {
      try { localStorage.setItem(TOWN_BACKUP, last); } catch { /* storage full: the town itself matters more */ }
    }
    try { localStorage.setItem(TOWN_STORE, text); }
    catch {
      localStorage.removeItem(TOWN_BACKUP); // makes room; the last town is still in place
      localStorage.setItem(TOWN_STORE, text);
    }
    return true;
  },
  set_town_aside({ text }) {
    if (localStorage.getItem(TOWN_STORE) !== text) return false;
    localStorage.setItem(TOWN_DAMAGED, text);
    localStorage.removeItem(TOWN_STORE);
    return true;
  },
  delete_town() {
    for (const key of [TOWN_BACKUP, TOWN_STORE, TOWN_DAMAGED]) localStorage.removeItem(key);
    return null;
  },
};

function whole(text) {
  try { JSON.parse(text); return true; } catch { return false; }
}

/** What "Export local data" saves: the state, and the town when there is one. */
function localData() {
  const town = localStorage.getItem(TOWN_STORE);
  return town === null ? read() : { ...read(), town: whole(town) ? JSON.parse(town) : town };
}

/** Notifications and sharing, kept in this browser; the same shape as on the desktop. */
function socialPrefs() {
  const c = read().config ?? {};
  return {
    notify_messages: c.notify_messages !== false,
    notify_invites: c.notify_invites !== false,
    notify_free_together: c.notify_free_together !== false,
    quiet_hours: c.quiet_hours !== false,
    share_activity: ['always', 'never'].includes(c.share_activity) ? c.share_activity : 'ask',
  };
}

async function dispatch(cmd, args) {
  if (cmd === 'get_social_prefs') return socialPrefs();
  if (cmd === 'set_social_prefs') {
    const { notify_messages, notify_invites, notify_free_together, quiet_hours, share_activity } = args.prefs;
    save({ config: { ...read().config, notify_messages, notify_invites, notify_free_together, quiet_hours, share_activity } });
    return socialPrefs();
  }
  if (cmd === 'get_notify_invites') return notifyInvites();
  if (cmd === 'set_notify_invites') {
    save({ config: { ...read().config, notify_invites: args.enabled } });
    return;
  }
  if (cmd === 'account_status') return { signed_in: Boolean(await session()) };
  if (cmd === 'sign_in') {
    if (!window.isSecureContext) throw new Error('Open the HTTPS test link to sign in.');
    const { error } = await auth.auth.signInWithOAuth({ provider: args.provider, options: { redirectTo: `${location.origin}/auth/callback` } });
    if (error) throw new Error(error.message);
    return new Promise(() => {}); // The browser continues on the provider's page.
  }
  if (cmd === 'sign_out') {
    const { error } = await auth.auth.signOut();
    if (error) throw new Error(error.message);
    return;
  }
  if (cmd === 'open_link') {
    const url = new URL(args.url);
    if (!['https:', 'http:', 'steam:'].includes(url.protocol)) throw new Error('Unsupported link');
    window.open(url.href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (cmd === 'remind') {
    // The browser's own notification when allowed; otherwise the app shows a message itself.
    if ('Notification' in window && Notification.permission === 'granted') new Notification(args.title, { body: args.body });
    else throw new Error('notifications are off');
    return;
  }
  if (cmd === 'live_status') return false; // Polling also covers reconnects and tab suspension.
  if (cmd === 'steam_scan') throw new Error('Enter your Steam profile and a Web API key to import your public library.');
  if (cmd === 'open_data_dir') return download(localData());
  if (cmd === 'update_status') return { current: 'Web', auto: true, available: null };
  if (cmd === 'check_update' || cmd === 'install_update') { await navigator.serviceWorker?.getRegistration().then((r) => r?.update()); return null; }
  if (cmd === 'set_auto_update') return;
  if (cmd === 'assistant_stop') {
    const cancelled = rpc(cmd, args).catch(() => {});
    controllers.get(args.chat)?.abort();
    await cancelled;
    return;
  }
  if (cmd === 'assistant_send') {
    const controller = new AbortController();
    controllers.set(args.chat, controller);
    try {
      const reply = await rpc(cmd, args, controller.signal);
      emit('assistant-ideas', { chat: args.chat, ideas: reply.ideas });
      return reply;
    } catch (error) {
      if (error.name === 'AbortError') return { text: '', ideas: [], stopped: true };
      throw error;
    } finally { controllers.delete(args.chat); }
  }
  if (cmd === 'assistant_status') {
    const value = await rpc(cmd, args);
    value.account = (await session())?.user.id ?? null;
    return value;
  }
  if (cmd === 'save_settings') {
    const secrets = keys();
    for (const name of ['steam', 'youtube', 'mistral']) {
      if (args.input[`clear_${name}_key`]) delete secrets[name];
      if (args.input[`${name}_key`]?.trim()) secrets[name] = args.input[`${name}_key`].trim();
    }
    sessionStorage.setItem(KEY_STORE, JSON.stringify(secrets));
    args = { ...args, input: { ...args.input, steam_key: null, youtube_key: null, mistral_key: null } };
  }
  if (cmd === 'refresh') {
    const state = read();
    const key = JSON.stringify([state.config, state.library?.imported_at, keys()]);
    if (refreshTask && key === refreshKey) return refreshTask;
    refreshKey = key;
    const generation = ++refreshGeneration;
    if (lastOnlineStatus) emit('online-updated', { ...lastOnlineStatus, loading: true });
    refreshTask = (async () => {
      const result = await rpc(cmd, args, undefined, false);
      if (generation === refreshGeneration) {
        save(result.patch);
        refreshedAt = Date.now();
        lastOnlineStatus = result.value;
        emit('online-updated', result.value);
      }
      return result.value;
    })().finally(() => { if (generation === refreshGeneration) refreshTask = null; });
    return refreshTask;
  }
  const value = await rpc(cmd, args);
  if (cmd === 'bootstrap') lastOnlineStatus = value.online;
  if (cmd === 'bootstrap' && Date.now() - refreshedAt > 600000) setTimeout(() => invoke('refresh').catch(() => {}), 0);
  if (cmd === 'export_my_data') return download(value);
  if (cmd === 'delete_my_account') await auth.auth.signOut({ scope: 'local' });
  if (cmd === 'set_city' || cmd === 'save_settings' || cmd === 'steam_import' || cmd === 'steam_forget') {
    setTimeout(() => invoke('refresh').catch(() => {}), 0);
  }
  return value;
}

export async function invoke(cmd, args = {}) {
  // One tab at a time, as each looks at the town before changing it.
  if (TOWN[cmd]) return navigator.locks ? navigator.locks.request(TOWN_STORE, () => TOWN[cmd](args)) : TOWN[cmd](args);
  ready ??= initialize().catch((error) => { ready = null; throw error; });
  await ready;
  if (MUTATIONS.has(cmd)) return serialized(() => dispatch(cmd, args));
  return dispatch(cmd, args);
}
