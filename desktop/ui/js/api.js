// Every call to the Rust side goes through here. Command names match desktop/src/commands.rs.

const tauri = window.__TAURI__;
export const inTauri = Boolean(tauri?.core?.invoke);

const web = () => import('./web-api.js');
const invoke = (cmd, args) => inTauri ? tauri.core.invoke(cmd, args) : web().then((w) => w.invoke(cmd, args));

export const listen = (event, cb) => inTauri ? tauri.event.listen(event, (e) => cb(e.payload)) : web().then((w) => w.listen(event, cb));

export const api = {
  bootstrap: () => invoke('bootstrap'),
  /** Desktop only: 'restored' or 'lost' when the history file was found damaged at startup, told once. */
  historyNotice: () => invoke('history_notice'),
  onlineStatus: () => invoke('online_status'),
  refresh: () => invoke('refresh'),
  suggest: (req, exclude = [], party = [], mates = []) => invoke('suggest', { req, exclude, perCategory: 4, party, mates }),
  surprise: (req, exclude = [], party = [], mates = []) => invoke('surprise', { req, exclude, party, mates }),
  pick: (id) => invoke('pick', { id }),
  // Passed over for now (a light, fading signal) / never again (undone from Settings).
  passIdea: (id) => invoke('pass_idea', { id }),
  hideIdea: (id) => invoke('hide_idea', { id }),
  unhideIdea: (id) => invoke('unhide_idea', { id }),
  hiddenIdeas: () => invoke('hidden_ideas'),
  // Your own ideas (Settings): stored with the settings, ranked with the built-in ones.
  myIdeas: () => invoke('my_ideas'),
  addMyIdea: (input) => invoke('add_my_idea', { input }),
  removeMyIdea: (id) => invoke('remove_my_idea', { id }),
  // Real places near your city for an idea (OpenStreetMap, only when asked).
  nearbyPlaces: (id) => invoke('nearby_places', { id }),
  open: (url) => invoke('open_link', { url }),
  rate: (id, ts, rating) => invoke('rate', { id, ts, rating }),
  // "I'm done": keeps the mark of your stamp and returns what it brought (badges, full sets, challenge).
  stampPick: (id, ts, imprint) => invoke('stamp_pick', { id, ts, imprint }),
  history: () => invoke('get_history'),
  // The paper town, through town/store.js only. `dayOne`: old, never answered activities count too, once.
  townEarned: (dayOne) => invoke('town_earned', { dayOne }),
  readTown: () => invoke('read_town'),
  // Both resolve to false, with nothing done, when the town is no longer the text given first.
  writeTown: (base, text) => invoke('write_town', { base, text }),
  setTownAside: (text) => invoke('set_town_aside', { text }),
  deleteTown: () => invoke('delete_town'),
  settings: () => invoke('get_settings'),
  saveSettings: (input) => invoke('save_settings', { input }),
  openDataDir: () => invoke('open_data_dir'),
  searchCities: (query) => invoke('search_cities', { query }),
  setCity: (place) => invoke('set_city', { place }),
  /** The app's language, for YouTube channels and searches. Resolves to true when it changed. */
  setAppLang: (lang) => invoke('set_lang', { lang }),
  steamScan: () => invoke('steam_scan'),
  steamImport: (steamId64) => invoke('steam_import', { steamId64 }),
  steamForget: () => invoke('steam_forget'),
  finishWelcome: (interests = null) => invoke('finish_welcome', { interests }),
  // Friend codes: nothing is sent anywhere, the user shares the code themselves.
  myFriendCode: (name = null, avatar = null) => invoke('my_friend_code', { name, avatar }),
  friends: () => invoke('get_friends'),
  addFriend: (code) => invoke('add_friend', { code }),
  removeFriend: (name) => invoke('remove_friend', { name }),
  // Online account (opt-in). Nothing here runs until the user signs in.
  accountStatus: () => invoke('account_status'),
  signIn: (provider) => invoke('sign_in', { provider }),
  signOut: () => invoke('sign_out'),
  account: () => invoke('get_account'),
  profilePhotos: (ids) => invoke('profile_photos', { ids }),
  saveProfile: (edit) => invoke('save_profile', { edit }),
  resetFriendTag: () => invoke('reset_friend_tag'),
  liveStatus: () => invoke('live_status'),
  recap: () => invoke('get_recap'),
  // The ticket book (local only): stamps, badges, challenge, ticket of the day.
  book: () => invoke('get_book'),
  today: () => invoke('get_today'),
  // The idea offered when a game ends: the first of these built-in ideas that isn't hidden (or null).
  gameIdea: (ids) => invoke('game_idea', { ids }),
  // The daily quiz (offline: questions ship with the app).
  quiz: () => invoke('get_quiz'),
  finishQuiz: (answers) => invoke('finish_quiz', { answers }),
  // The puzzles of the day (offline: the puzzles ship with the app, js/puzzles/days.js).
  puzzles: () => invoke('get_puzzles'),
  finishPuzzle: (kind, secs, score = null) => invoke('finish_puzzle', { kind, secs, score }),
  // Guess the activity: today's five photos, from the ideas that have one (their ids).
  guessRound: (photos) => invoke('guess_round', { photos }),
  // Bonus round from Open Trivia DB (network, only when asked).
  bonusQuiz: () => invoke('bonus_quiz'),
  // Ranked (signed in): seasons, boards, player cards.
  rankedOverview: (scope) => invoke('ranked_overview', { scope }),
  playerCard: (userId) => invoke('player_card', { userId }),
  // Shapes only: which piece stands where. Never the town's file, which holds what you did.
  visitTown: (userId) => invoke('visit_town', { userId }),
  shareTown: (sheet) => invoke('share_town', { sheet }),
  setGlobalRanking: (enabled) => invoke('set_global_ranking', { enabled }),
  syncPoints: () => invoke('sync_points'),
  // Meet (people who chose to be visible) and quiz duels with friends.
  meetPeople: () => invoke('meet_people'),
  requestFriend: (userId) => invoke('request_friend', { userId }),
  myDuels: () => invoke('my_duels'),
  createDuel: (friend) => invoke('create_duel', { friend }),
  duelQuestions: (id, questions) => invoke('duel_questions', { id, questions }),
  playDuel: (id, questions, answers) => invoke('play_duel', { id, questions, answers }),
  dropDuel: (id) => invoke('drop_duel', { id }),
  // Ticket Tower duels. `rules` is RULES_VERSION of tower/logic.js. `supported` is false while the
  // server doesn't have them. To send one: startTowerRound, play its seed, then createTowerDuel within
  // 15 minutes. To answer one: openTowerDuel (the seed, the ghost and the score to beat), then
  // playTowerDuel within 10 minutes. The server replays the presses: no score is ever sent.
  towerDuels: () => invoke('tower_duels'),
  startTowerRound: (rules) => invoke('start_tower_round', { rules }),
  createTowerDuel: (opponent, presses, seed, rules) => invoke('create_tower_duel', { opponent, presses, seed, rules }),
  openTowerDuel: (id, rules) => invoke('open_tower_duel', { id, rules }),
  playTowerDuel: (id, presses) => invoke('play_tower_duel', { id, presses }),
  dropTowerDuel: (id) => invoke('drop_tower_duel', { id }),
  towerDuelRuns: (id) => invoke('tower_duel_runs', { id }),
  // Two-player games with friends (moves are checked on the server).
  gameAction: (request) => invoke('game_action', { request }),
  myMatches: () => invoke('my_matches'),
  gameLeaderboard: (game, scope) => invoke('game_leaderboard', { game, scope }),
  leaveMatch: (id) => invoke('leave_match', { id }),
  hideMatch: (id) => invoke('hide_match', { id }),
  hideFinishedMatches: () => invoke('hide_finished_matches'),
  playNow: (req, mate) => invoke('play_now', { req, mate }),
  headToHead: (other, game = null) => invoke('head_to_head', { other, game }),
  // Live games: you have this game open; how long ago the other player had it open (seconds or null).
  matchHere: (id) => invoke('match_here', { id }),
  // Friends' times on the games of the day (signed in, and only if the player shares theirs).
  shareDailyResult: (day, kind, secs, score = null) => invoke('share_daily_result', { day, kind, secs, score }),
  stopSharingDaily: () => invoke('stop_sharing_daily_results'),
  friendsDaily: (day) => invoke('friends_daily_results', { day }),
  // Evenings: two times, up to three things to do, answers in one click.
  myEvenings: () => invoke('my_evenings'),
  createEvening: (evening) => invoke('create_evening', { evening }),
  answerEvening: (id, slots, activity = null) => invoke('answer_evening', { id, slots, activity }),
  settleEvening: (id, slot, activity) => invoke('settle_evening', { id, slot, activity }),
  cancelEvening: (id) => invoke('cancel_evening', { id }),
  remind: (title, body) => invoke('remind', { title, body }),
  // "Too long" / "already done" / "another time" about an idea on Discover.
  notNow: (id, reason, minutes) => invoke('not_now', { id, reason, minutes }),
  // Preferences on all your devices, only when asked.
  savePreferences: (extra) => invoke('save_preferences', { extra }),
  loadPreferences: () => invoke('load_preferences'),
  preferencesStatus: () => invoke('preferences_status'),
  forgetPreferences: () => invoke('forget_preferences'),
  // Friends' feed and social settings.
  friendFeed: () => invoke('friend_feed'),
  sharePost: (post) => invoke('share_post', { post }),
  /** { supported, friends }: how many friends would see a post. */
  feedOptions: () => invoke('feed_options'),
  /** { client, idea_id, title, category, note }: sending the same `client` again never posts twice. */
  postActivity: (post) => invoke('post_activity', { post }),
  deletePost: (id) => invoke('delete_post', { id }),
  toggleReaction: (post, emoji) => invoke('toggle_reaction', { post, emoji }),
  socialPrefs: () => invoke('get_social_prefs'),
  setSocialPrefs: (prefs) => invoke('set_social_prefs', { prefs }),
  togetherStreaks: () => invoke('together_streaks'),
  // Shareable cards (drawn locally, saved to Downloads).
  periodRecap: (year) => invoke('period_recap', { year }),
  saveCard: (name, png) => invoke('save_card', { name, png }),
  getShareLibrary: () => invoke('get_share_library'),
  setShareLibrary: (enabled) => invoke('set_share_library', { enabled }),
  setFree: (minutes) => invoke('set_free', { minutes }),
  invites: () => invoke('get_invites'),
  sendInvites: (invites) => invoke('send_invites', { invites }),
  answerInvite: (id, accept) => invoke('answer_invite', { id, accept }),
  cancelInvite: (id) => invoke('cancel_invite', { id }),
  getNotifyMessages: () => invoke('get_notify_messages'),
  getNotifyInvites: () => invoke('get_notify_invites'),
  setNotifyInvites: (enabled) => invoke('set_notify_invites', { enabled }),
  // Updates: GitHub releases, signed (src/updates.rs).
  updateStatus: () => invoke('update_status'),
  setAutoUpdate: (enabled) => invoke('set_auto_update', { enabled }),
  checkUpdate: () => invoke('check_update'),
  installUpdate: () => invoke('install_update'),
  setNotifyMessages: (enabled) => invoke('set_notify_messages', { enabled }),
  exportMyData: () => invoke('export_my_data'),
  deleteMyAccount: () => invoke('delete_my_account'),
  reportPost: (id, reason, details) => invoke('report_post', { id, reason, details }),
  reportedPosts: () => invoke('reported_posts'),
  decideReportedPost: (report, remove) => invoke('decide_reported_post', { report, remove }),
  reportedPeople: () => invoke('reported_people'),
  decideReportedPerson: (report, warn) => invoke('decide_reported_person', { report, warn }),
  // What the team decided about your posts and your reports.
  myNotices: () => invoke('my_notices'),
  noticesSeen: (last) => invoke('notices_seen', { last }),
  reportUser: (userId, reason, details, messageIds) => invoke('report_user', { userId, reason, details, messageIds }),
  // "Report a problem" (works signed out) and the admins' Tickets tab.
  sendSupportTicket: (ticket) => invoke('send_support_ticket', { ticket }),
  supportIsAdmin: () => invoke('support_is_admin'),
  supportTickets: (status = null) => invoke('support_tickets', { status }),
  supportTicketPhotos: (id) => invoke('support_ticket_photos', { id }),
  updateSupportTicket: (id, status, note) => invoke('update_support_ticket', { id, status, note }),
  socialOverview: () => invoke('social_overview'),
  friendRequest: (tag) => invoke('friend_request', { tag }),
  acceptFriend: (userId) => invoke('accept_friend', { userId }),
  unfriend: (userId) => invoke('unfriend', { userId }),
  blockUser: (userId) => invoke('block_user', { userId }),
  openChat: (friend) => invoke('open_chat', { friend }),
  friendGroups: () => invoke('friend_groups'),
  manageFriendGroup: (edit) => invoke('manage_friend_group', { edit }),
  chatMessages: (conversation, after = 0) => invoke('chat_messages', { conversation, after }),
  sendMessage: (conversation, body) => invoke('send_message', { conversation, body }),
  // A surprise made for this account only (shown once).
  mySurprise: () => invoke('my_surprise'),
  surpriseSeen: (id) => invoke('surprise_seen', { id }),
  changedMessages: (conversation, since) => invoke('changed_messages', { conversation, since }),
  reactToMessage: (id, emoji) => invoke('react_to_message', { id, emoji }),
  editMessage: (id, body) => invoke('edit_message', { id, body }),
  markRead: (conversation, upTo) => invoke('mark_read', { conversation, upTo }),
  // The chat assistant (Mistral, opt-in). The key never comes back to the UI.
  assistantStatus: () => invoke('assistant_status'),
  assistantModels: () => invoke('assistant_models'),
  assistantSend: (chat, messages, mood, lang) => invoke('assistant_send', { chat, messages, mood, lang }),
  assistantStop: (chat) => invoke('assistant_stop', { chat }),
};
