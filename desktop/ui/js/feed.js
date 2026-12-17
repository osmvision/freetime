// Friends' feed: what you and your friends did in the last 7 days, in your own words, with quick reactions.
// Posting is on purpose: the stamping window offers it at the end (showStep), History does for a week (openShow).
// Friends only, and only the friends you had at that moment; posts are deleted after 30 days; reaction counts are
// shown to the author only.

import { api } from './api.js';
import { avatar } from './avatars.js';
import { btn, emptyState, errText, fill, h, icon, pageHead, toast } from './dom.js';
import { locale } from './i18n.js';
import { photo } from './photos.js';
import { reportForm } from './report.js';

/** The reactions: what the database calls them, the drawing, the word. */
const REACTIONS = [
  ['fire', 'flame', 'Fire'],
  ['laugh', 'laugh', 'Funny'],
  ['eyes', 'eye', 'I’m curious'],
  ['clap', 'party-popper', 'Well done'],
];

const KIND = {
  quiz: ['graduation-cap', 'Today’s quiz'],
  badge: ['award', 'New badge'],
};

/** How long ago today, the time on the other days: the heading above already says which one. */
function when(iso) {
  if (new Date(iso).toDateString() !== new Date().toDateString()) {
    return new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  }
  const secs = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  for (const [unit, n] of [['hour', 3600], ['minute', 60]]) {
    if (Math.abs(secs) >= n) return rtf.format(Math.round(secs / n), unit);
  }
  return rtf.format(0, 'minute');
}

/** "today", "yesterday", then the day's name, in the app's language. */
function dayName(date) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  return days < 2
    ? new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(-days, 'day')
    : new Intl.DateTimeFormat(locale(), { weekday: 'long' }).format(date);
}

function reactions(p) {
  if (p.own) {
    const given = REACTIONS.filter(([id]) => p.counts?.[id]);
    return h('div', { class: 'reactions' }, given.length
      ? given.map(([id, name, word]) => h('span', { class: 'react-count', title: word }, icon(name), h('span', { class: 'visually-hidden' }, word), h('b', { class: 'figures' }, String(p.counts[id]))))
      : h('span', { class: 'mini-sub' }, 'No reactions yet'));
  }
  const mine = new Set(p.mine ?? []);
  return h(
    'div',
    { class: 'reactions', role: 'group', 'aria-label': 'React' },
    REACTIONS.map(([id, name, word]) => {
      const b = h('button', { type: 'button', class: 'react', 'aria-pressed': String(mine.has(id)), 'aria-label': word, title: word }, icon(name));
      let busy = false;
      b.addEventListener('click', async () => {
        if (busy) return;
        busy = true;
        const before = b.getAttribute('aria-pressed');
        // Pressed at once, put back if the server never heard of it.
        b.setAttribute('aria-pressed', String(before !== 'true'));
        try {
          b.setAttribute('aria-pressed', String(await api.toggleReaction(p.id, id)));
        } catch (err) {
          b.setAttribute('aria-pressed', before);
          toast(errText(err), 'error');
        } finally {
          busy = false;
        }
      });
      return b;
    }),
  );
}

/** The picture a game or a video has in its store: only the id travels with a post. */
function storePicture(id = '') {
  const game = /^steam:(\d{1,10})$/.exec(id);
  if (game) return `https://cdn.akamai.steamstatic.com/steam/apps/${game[1]}/header.jpg`;
  const video = /^yt:([\w-]{11})$/.exec(id);
  return video ? `https://i.ytimg.com/vi/${video[1]}/mqdefault.jpg` : null;
}

function postCard(p, ctx, reload) {
  const [kindIcon, kindLabel] = KIND[p.kind] ?? [];
  const extra = h('div');
  const stub = kindIcon
    ? h('div', { class: 'feed-stub plain' }, icon(kindIcon))
    : h('div', { class: 'feed-stub' }, photo({ id: p.idea_id, image: storePicture(p.idea_id), category: p.category, title: p.title }));
  return h(
    'li',
    { class: 'feed-post' },
    stub,
    h(
      'div',
      { class: 'feed-main' },
      h(
        'div',
        { class: 'feed-head' },
        avatar({ icon: p.avatar_icon, color: p.avatar_color, userId: p.author }, 'sm'),
        p.own ? h('span', { class: 'feed-who' }, 'You') : h('span', { class: 'feed-who', translate: 'no' }, p.display_name),
        h('time', { class: 'feed-when', datetime: p.created_at }, when(p.created_at)),
        p.own
          ? btn({
              label: 'Delete this post',
              icon: 'trash-2',
              kind: 'quiet',
              small: true,
              square: true,
              onclick: async () => {
                try {
                  await api.deletePost(p.id);
                  reload();
                } catch (e) {
                  toast(errText(e), 'error');
                }
              },
            })
          : btn({ label: 'Report this post', icon: 'flag', kind: 'quiet', small: true, square: true, onclick: () => report(p, extra, reload) }),
      ),
      // Idea titles go through the ideas dictionary (protected); badge titles through the normal one.
      h('h3', { class: p.kind === 'badge' ? 'feed-what feed-badge' : 'feed-what' }, p.title),
      kindLabel || p.detail
        ? h('p', { class: 'feed-detail' }, kindLabel ? h('span', {}, kindLabel) : null, p.detail ? h('span', { class: 'figures' }, p.detail) : null)
        : null,
      p.note ? h('p', { class: 'feed-note', translate: 'no' }, p.note) : null,
      h('div', { class: 'feed-foot' }, reactions(p), p.own ? null : answers(p, ctx)),
      extra,
    ),
  );
}

/** The report first, then the offer to block: once blocked, there would be nothing left to report. */
function report(p, box, reload) {
  if (box.firstChild) return box.replaceChildren();
  box.replaceChildren(reportForm({
    title: 'Report this post to the freetime team',
    send: (reason, details) => api.reportPost(p.id, reason, details),
    onDone: () => {
      box.replaceChildren(h(
        'div',
        { class: 'report-form', role: 'status' },
        h('strong', {}, 'You won’t see this post again.'),
        h(
          'div',
          { class: 'report-foot' },
          btn({ label: 'Done', small: true, onclick: reload }),
          btn({ label: `Block ${p.display_name}`, icon: 'ban', kind: 'quiet', small: true, onclick: async () => {
            try {
              await api.blockUser(p.author);
              toast(`${p.display_name} blocked`, 'ok');
              reload();
            } catch (e) {
              toast(errText(e), 'error');
            }
          } }),
        ),
      ));
      box.querySelector('button').focus();
    },
  }));
  box.querySelector('button').focus();
}

/** What a friend's post leads to: doing it yourself, or talking about it. */
function answers(p, ctx) {
  // Only ideas everybody has: a friend's game or video may not be yours to start.
  const too = p.kind === 'pick' && p.idea_id?.startsWith('idea:')
    ? btn({ label: 'Do it too', icon: 'play', small: true, onclick: async () => {
        too.disabled = true;
        try {
          const idea = await api.gameIdea([p.idea_id]);
          if (!idea) return toast('You asked never to see this idea. You can bring it back in Settings.', 'info', 5000);
          await ctx.startIdea(idea);
          ctx.goto('discover');
        } catch (e) {
          toast(errText(e), 'error');
        } finally {
          too.disabled = false;
        }
      } })
    : null;
  return h(
    'div',
    { class: 'feed-answers' },
    btn({ label: 'Write to them', icon: 'message-circle', kind: 'quiet', small: true, onclick: () => ctx.openChat(p.author) }),
    too,
  );
}

/** Past this many posts from one friend in a day, the others wait behind a button: nobody fills the page. */
const A_DAY = 2;

function postList(posts, ctx, reload) {
  const groups = new Map(); // one friend
  const items = [];
  for (const p of posts) {
    const group = groups.get(p.author) ?? { seen: 0, more: null };
    groups.set(p.author, group);
    group.seen += 1;
    if (p.own || group.seen <= A_DAY) {
      items.push(postCard(p, ctx, reload));
      continue;
    }
    if (!group.more) {
      group.more = { posts: [], who: p.display_name, li: h('li', { class: 'feed-more' }) };
      items.push(group.more.li);
    }
    group.more.posts.push(p);
  }
  for (const { more } of groups.values()) {
    if (!more) continue;
    more.li.append(btn({ label: `${more.posts.length} more from ${more.who}`, icon: 'chevron-down', kind: 'quiet', small: true, onclick: () => {
      const cards = more.posts.map((p) => postCard(p, ctx, reload));
      more.li.replaceWith(...cards);
      cards[0].setAttribute('tabindex', '-1');
      cards[0].focus({ preventScroll: true });
    } }));
  }
  return items;
}

/** One list per day, newest first. */
function byDay(posts, ctx, reload) {
  const days = new Map();
  for (const p of posts) {
    const key = new Date(p.created_at).toDateString();
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(p);
  }
  return [...days.values()].map((list) => h('section', { class: 'feed-day' },
    h('h2', { translate: 'no' }, dayName(new Date(list[0].created_at))),
    h('ol', { class: 'feed' }, postList(list, ctx, reload))));
}

let shown = null; // the feed on screen: { box, reload, at }

// Back to the window after a while: the feed catches up, unless you are in the middle of something in it.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !shown?.box.isConnected || shown.box.closest('[hidden]')) return;
  if (Date.now() - shown.at > 60000 && !shown.box.contains(document.activeElement)) shown.reload();
});

// ---------------------------------------------------------------- the dot on the tab

const SEEN = 'freetime.feed.seen'; // the newest post you had on screen
let dotAt = 0;

function setDot(on) {
  document.getElementById('feed-dot').hidden = !on;
  document.getElementById('feed-tab').title = on ? 'Feed: something new from your friends (Alt+6)' : 'Feed (Alt+6)';
}

const newest = (posts) => Math.max(0, ...posts.filter((p) => !p.own).map((p) => p.id));

function seen(posts) {
  try {
    localStorage.setItem(SEEN, String(Math.max(newest(posts), Number(localStorage.getItem(SEEN)) || 0)));
  } catch {
    // Private mode: the dot comes back next time.
  }
  setDot(false);
}

/** A dot while a friend posted something you haven't had on screen. No count: nothing to catch up on. */
export async function refreshDot() {
  dotAt = Date.now();
  try {
    if (!(await api.accountStatus()).signed_in) return setDot(false);
    const posts = await api.friendFeed();
    if (shown?.box.isConnected && !shown.box.closest('[hidden]')) return;
    setDot(newest(posts) > (Number(localStorage.getItem(SEEN)) || 0));
  } catch {
    // Offline: the dot stays as it was.
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && dotAt && Date.now() - dotAt > 300000) refreshDot();
});

// ---------------------------------------------------------------- the screen

export async function render(root, ctx) {
  const box = h('div');
  root.replaceChildren(pageHead('Feed', 'What you and your friends did this week.'), box);
  fill(box, h('div', { class: 'ghost feed-ghost' }), h('div', { class: 'ghost feed-ghost' }));
  const status = await api.accountStatus().catch(() => ({ signed_in: false }));
  if (!box.isConnected) return;
  if (status.signed_in) return renderFeed(box, ctx);
  fill(box, emptyState({
    icon: 'users',
    title: 'Sign in to see what your friends are up to',
    text: 'Optional: your profile lives in Settings.',
    actions: [btn({ label: 'Go to profile', icon: 'log-in', kind: 'primary', onclick: () => ctx.goto('settings', { focus: 'profile' }) })],
  }));
}

/** The last thing you did, if your friends could hear about it and you haven't answered yet. */
async function untold(posts) {
  try {
    const last = (await api.history()).entries.reduce((a, b) => (a && a.ts >= b.ts ? a : b), null);
    if (!last || last.rating === 0 || !showable(last.id) || Date.now() / 1000 - last.ts > 2 * 86400) return null;
    if (posts.some((p) => p.own && p.idea_id === last.id) || localStorage.getItem(KEPT_ONE) === last.id) return null;
    if ((await api.socialPrefs()).share_activity !== 'ask' || !(await audience())?.friends) return null;
    return last;
  } catch {
    return null;
  }
}

async function offerUntold(box, posts, ctx) {
  const last = await untold(posts);
  if (!last || !box.isConnected || box.querySelector('.feed-untold')) return;
  box.prepend(h('div', { class: 'strip feed-untold' },
    icon('ticket'),
    h('div', { class: 'strip-text' }, h('strong', {}, last.title), h('span', {}, 'Your friends don’t know yet.')),
    btn({ label: 'Show your friends', icon: 'send', small: true, onclick: () => openShow(last, async (answer) => {
      if (answer === 'posted') await renderFeed(box, ctx);
      else box.querySelector('.feed-untold')?.remove();
      const next = box.querySelector('.feed-post');
      next?.setAttribute('tabindex', '-1');
      next?.focus({ preventScroll: true });
    }) })));
}

async function renderFeed(box, ctx) {
  let posts;
  try {
    posts = await api.friendFeed();
  } catch (e) {
    fill(box, emptyState({ icon: 'triangle-alert', title: 'Could not load the feed', text: errText(e), actions: [btn({ label: 'Try again', onclick: () => renderFeed(box, ctx) })] }));
    return;
  }
  const reload = () => renderFeed(box, ctx);
  shown = { box, reload, at: Date.now() };
  seen(posts);
  if (!posts.length) {
    const alone = (await audience())?.friends === 0;
    fill(
      box,
      alone
        ? emptyState({
            icon: 'users',
            title: 'The feed needs a friend or two',
            text: 'Add people you know: you’ll see what they did this week, and they’ll see what you choose to show.',
            actions: [btn({ label: 'Add a friend', icon: 'user-plus', kind: 'primary', onclick: () => ctx.goto('friends', { tab: 'friends' }) })],
          })
        : emptyState({
            icon: 'gallery-vertical-end',
            title: 'Nothing new yet',
            text: 'Do something, stamp your ticket, and tell your friends how it went. What they do shows up here too.',
            actions: [btn({ label: 'Find something to do', icon: 'compass', kind: 'primary', onclick: () => ctx.goto('discover') })],
          }),
    );
    if (!alone) offerUntold(box, posts, ctx);
    return;
  }
  fill(
    box,
    byDay(posts, ctx, reload),
    h('p', { class: 'feed-end' }, icon('check'), 'You’re up to date. The feed shows the last 7 days.'),
  );
  offerUntold(box, posts, ctx);
}

// ---------------------------------------------------------------- showing what you did

const NOTE_MAX = 200;
const KEPT = 'freetime.show.kept'; // how many times in a row you kept it to yourself
const OFFER_STOP_AFTER = 3;
const KEPT_ONE = 'freetime.show.kept-one'; // the last thing you kept to yourself: the feed doesn't ask again

let prefs = null;
let prompt = null;

export const invalidatePrefs = () => (prefs = null);

const keptInARow = () => Number(localStorage.getItem(KEPT)) || 0;
const setKeptInARow = (n, id = '') => {
  try {
    localStorage.setItem(KEPT, String(n));
    localStorage.setItem(KEPT_ONE, id);
  } catch {
    // Private mode: it keeps asking, as before.
  }
};

/** Who would see a post: { friends }, or null when you can't post (signed out, offline, or a server without it). */
async function audience() {
  try {
    if (!(await api.accountStatus()).signed_in) return null;
    const { supported, friends } = await api.feedOptions();
    return supported ? { friends } : null;
  } catch {
    return null;
  }
}

/** Your own ideas have no id the server takes: they stay with you. */
const showable = (id) => /^(idea|steam|yt|epic):./.test(id ?? '');

const item = (pick) => ({ kind: 'pick', idea_id: pick.id, title: pick.title, category: pick.category ?? '', detail: '' });

async function undo(id) {
  try {
    await api.deletePost(id);
    toast('Deleted. Nobody sees it anymore.', 'ok');
    if (shown?.box.isConnected) shown.reload();
  } catch (e) {
    toast(errText(e), 'error');
  }
}

const posted = (id) => toast('Your friends can see it', 'ok', 8000, { label: 'Undo', onclick: () => undo(id) });

/**
 * "Show your friends?": one sentence if you like, then Post or Keep to myself. `done('posted' | 'kept')` once
 * answered; a failure stays here, with your words. Used in the stamping window and in a window of its own.
 */
function showForm(pick, friends, done, { mayStop = false } = {}) {
  const client = crypto.randomUUID(); // the same for every try: a lost answer never posts twice
  const note = h('textarea', { class: 'input show-note', rows: 2, maxlength: NOTE_MAX, placeholder: 'How did it go? One sentence, if you like.', 'aria-label': 'Your sentence' });
  const error = h('p', { class: 'show-error', role: 'alert' });
  const post = btn({ label: 'Post', icon: 'send', kind: 'primary', small: true, onclick: () => send() });
  const keep = btn({ label: 'Keep to myself', kind: 'quiet', small: true, onclick: () => { setKeptInARow(keptInARow() + 1, pick.id); done('kept'); } });
  const stop = mayStop && keptInARow() >= OFFER_STOP_AFTER
    ? btn({ label: 'Stop asking', kind: 'quiet', small: true, onclick: async () => {
        try {
          prefs = await api.setSocialPrefs({ ...prefs, share_activity: 'never' });
          toast('It won’t ask again. You can still show an activity from History.', 'ok', 5000);
        } catch (e) {
          toast(errText(e), 'error');
        }
        done('kept');
      } })
    : null;
  let sending = false;
  async function send() {
    if (sending) return;
    sending = true;
    for (const el of [note, post, keep]) el.disabled = true;
    error.textContent = '';
    try {
      const id = await api.postActivity({ client, idea_id: pick.id, title: pick.title, category: pick.category ?? '', note: note.value });
      setKeptInARow(0);
      posted(id);
      done('posted');
    } catch (e) {
      sending = false;
      for (const el of [note, post, keep]) el.disabled = false;
      error.textContent = errText(e);
      post.focus();
    }
  }
  // One sentence, one line: Enter posts it. Heard here and not as a key, which the windows around keep to themselves.
  note.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    e.preventDefault();
    send();
  });
  return h(
    'div',
    { class: 'show-form', role: 'group', 'aria-labelledby': 'show-title' },
    h('h2', { id: 'show-title' }, 'Show your friends?'),
    note,
    h('p', { class: 'show-seen' }, icon('eye'), friends === 1 ? 'Seen by your 1 friend for 7 days' : `Seen by your ${friends} friends for 7 days`),
    error,
    h('div', { class: 'show-actions' }, stop, keep, post),
  );
}

/**
 * The last step of the stamping window, or null when there is nothing to ask. Resolves to a function that makes the
 * form: `(done) => element`.
 */
export async function showStep(pick) {
  if (!showable(pick.id)) return null;
  const seenBy = await audience();
  if (!seenBy?.friends) return null;
  try {
    prefs ??= await api.socialPrefs();
  } catch {
    return null;
  }
  if (prefs.share_activity !== 'ask') return null;
  return (done) => showForm(pick, seenBy.friends, done, { mayStop: true });
}

/** Whether History can offer "Show your friends" at all. */
export const canShow = async () => Boolean((await audience())?.friends);

/** Past a week, a post would only be old news. */
export const showableEntry = (e) => showable(e.id) && Date.now() / 1000 - e.ts < 7 * 86400;

/** The same form in its own window: from History, the feed, and the question after a 👍. `after('posted' | 'kept')` once answered. */
export async function openShow(pick, after) {
  const seenBy = await audience();
  if (!seenBy?.friends) return toast('Your friends can’t be reached right now. Try again later.', 'error');
  const previousFocus = document.activeElement;
  const asleep = [...document.body.children].filter((el) => el.id !== 'toasts' && !el.inert && el.tagName !== 'SCRIPT');
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    for (const el of asleep) el.inert = false;
    backdrop.remove();
    if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
  };
  const onKey = (e) => {
    e.stopPropagation(); // the app's one-key shortcuts must not hear your sentence
    if (e.key === 'Escape') close();
    // The Enter that opened this window, still held down, must not post.
    if (e.repeat && e.key === 'Enter') e.preventDefault();
  };
  const card = h(
    'section',
    { class: 'quiz show-window', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'show-title' },
    h('div', { class: 'coupon-head' }, h('span', { translate: 'no' }, pick.title), h('button', { type: 'button', class: 'quiz-close', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h('div', { class: 'quiz-body' }, showForm(pick, seenBy.friends, (answer) => { close(); after?.(answer); })),
  );
  const backdrop = h('div', { class: 'quiz-backdrop', onclick: (e) => e.target === backdrop && close() }, card);
  for (const el of asleep) el.inert = true;
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey, true);
  card.querySelector('.show-note').focus();
}

async function share(pick) {
  try {
    posted(await api.sharePost(item(pick)));
  } catch (e) {
    toast(errText(e), 'error');
  }
}

/** After a 👍 outside the stamping window: share with friends, depending on Settings (ask, always, never). */
export async function offerShare(pick) {
  try {
    const status = await api.accountStatus();
    if (!status.signed_in) return;
    prefs ??= await api.socialPrefs();
  } catch {
    return;
  }
  if (prefs.share_activity === 'never') return;
  if (prefs.share_activity === 'always') return share(pick);
  const words = showable(pick.id) && Boolean((await audience())?.friends);
  prompt?.remove();
  const close = () => prompt?.remove();
  prompt = h(
    'aside',
    { class: 'update-notice share-prompt', role: 'status' },
    icon('sparkles'),
    h(
      'div',
      { class: 'update-text' },
      h('strong', {}, 'Share it with your friends?'),
      h('span', { class: 'share-title' }, pick.title),
      h(
        'div',
        { class: 'row' },
        btn({ label: 'Share', icon: 'send', kind: 'primary', small: true, onclick: () => { close(); if (words) openShow(pick); else share(pick); } }),
        btn({ label: 'Not this time', kind: 'quiet', small: true, onclick: close }),
        btn({
          label: 'Always share',
          kind: 'quiet',
          small: true,
          onclick: async () => {
            close();
            try {
              prefs = await api.setSocialPrefs({ ...prefs, share_activity: 'always' });
            } catch {
              // Kept as "ask".
            }
            share(pick);
          },
        }),
      ),
    ),
  );
  document.body.append(prompt);
  setTimeout(close, 20000);
}
