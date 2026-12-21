// The admins' Tickets tab: problem reports sent with "Report a problem". Only accounts listed as
// admins in the database get any rows; the tab itself only shows up for them.

import { api } from './api.js';
import { btn, emptyState, errText, fill, h, icon, pageHead, toast } from './dom.js';
import { t } from './i18n.js';
import { REASONS } from './report.js';
import { ticketPhotoSrc } from './support-photos.js';

const FILTERS = [
  ['open', 'To handle'],
  ['in_progress', 'In progress'],
  ['closed', 'Closed'],
  [null, 'All'],
];
const STATUS = { open: 'To handle', in_progress: 'In progress', closed: 'Closed' };
const CATEGORY = { bug: 'Something doesn’t work', account: 'Account or sign-in', idea: 'An idea', other: 'Something else' };
const SCREEN = { discover: 'Discover', friends: 'Friends', messages: 'Messages', history: 'Town', ranking: 'Ranking', settings: 'Settings', tickets: 'Tickets', assistant: 'Assistant' };

let filter = 'open';

/** The number of open tickets, for the tab's badge (0 when it can't be read). */
export async function openCount() {
  try {
    const [tickets, posts, people] = await Promise.all([api.supportTickets('open'), api.reportedPosts().catch(() => []), api.reportedPeople().catch(() => [])]);
    return tickets.length + posts.length + people.length;
  } catch {
    return 0;
  }
}

const decision = (label, icon, done, act, reload) => btn({ label, icon, small: true, onclick: async (e) => {
  e.currentTarget.disabled = true;
  try {
    await act();
    toast(done, 'ok');
  } catch (err) {
    toast(errText(err), 'error');
  }
  reload();
} });

/** The people somebody reported, with the messages they attached. Resolves to how many are waiting. */
async function reportedPeople(box, reload) {
  let people;
  try {
    people = await api.reportedPeople();
  } catch (e) {
    fill(box, h('p', { class: 'hint' }, errText(e)));
    return 0;
  }
  if (!people.length) return 0;
  const names = Object.fromEntries(REASONS);
  const decide = (r, warn, label, icon, done) => decision(label, icon, done, () => api.decideReportedPerson(r.id, warn), reload);
  fill(box, h('h2', {}, 'Reported people'), people.map((r) => h(
    'article',
    { class: 'ticket' },
    h('p', { class: 'ticket-meta' }, h('strong', {}, names[r.reason] ?? r.reason), h('span', { translate: 'no' }, r.name), h('span', { class: 'figures' }, when(r.created_at))),
    r.messages.map((m) => h('p', { class: 'ticket-message', translate: 'no' }, m)),
    r.details ? h('p', { class: 'hint', translate: 'no' }, r.details) : null,
    h('div', { class: 'report-foot' },
      decide(r, false, 'Nothing against the rules', 'check', 'Report closed'),
      decide(r, true, 'Send a warning', 'flag', 'The warning is sent')),
  )));
  return people.length;
}

/** The posts of the feed somebody reported. Resolves to how many are waiting. */
async function reportedPosts(box, reload) {
  let posts;
  try {
    posts = await api.reportedPosts();
  } catch (e) {
    fill(box, h('p', { class: 'hint' }, errText(e)));
    return 0;
  }
  if (!posts.length) return 0;
  const decide = (r, remove, label, icon, done) => decision(label, icon, done, () => api.decideReportedPost(r.id, remove), reload);
  const names = Object.fromEntries(REASONS);
  fill(box, h('h2', {}, 'Reported posts'), posts.map((r) => h(
    'article',
    { class: 'ticket' },
    h('p', { class: 'ticket-meta' }, h('strong', {}, names[r.reason] ?? r.reason), h('span', { translate: 'no' }, r.author_name ?? ''), h('span', { class: 'figures' }, when(r.created_at))),
    h('p', { class: 'ticket-message', translate: 'no' }, [r.title, r.note].filter(Boolean).join(' — ')),
    r.details ? h('p', { class: 'hint', translate: 'no' }, r.details) : null,
    r.still_there ? null : h('p', { class: 'hint' }, 'This post is already deleted.'),
    h('div', { class: 'report-foot' }, r.still_there
      ? [decide(r, false, 'Keep the post', 'check', 'The post stays'), decide(r, true, 'Remove the post', 'trash-2', 'The post is removed')]
      : decide(r, true, 'Close', 'check', 'Report closed')),
  )));
  return posts.length;
}

export async function render(root, ctx) {
  const reported = h('div', { class: 'tickets reported' });
  const people = h('div', { class: 'tickets reported' });
  const list = h('div', { class: 'tickets', 'aria-live': 'polite' }, h('div', { class: 'ghost', style: 'height:240px' }));
  const tabs = h(
    'div',
    { class: 'seg', role: 'tablist', 'aria-label': 'Tickets' },
    FILTERS.map(([id, label]) =>
      h(
        'button',
        {
          type: 'button',
          class: 'seg-btn',
          role: 'tab',
          'aria-selected': String(filter === id),
          onclick: () => {
            filter = id;
            render(root, ctx);
          },
        },
        label,
      ),
    ),
  );
  fill(
    root,
    pageHead(
      'Tickets',
      'Problems people reported with “Report a problem”. Only admins see this tab.',
      btn({ label: 'Refresh', icon: 'refresh-cw', kind: 'quiet', small: true, onclick: () => render(root, ctx) }),
    ),
    reported,
    people,
    tabs,
    list,
  );
  const reload = () => render(root, ctx);
  const waiting = (await Promise.all([reportedPosts(reported, reload), reportedPeople(people, reload)])).reduce((a, b) => a + b);

  let tickets;
  try {
    tickets = await api.supportTickets(filter);
  } catch (e) {
    fill(list, emptyState({ icon: 'triangle-alert', title: 'Tickets couldn’t be loaded', text: errText(e) }));
    return;
  }
  ctx?.setTickets?.(filter === 'open' ? tickets.length + waiting : undefined);
  if (!tickets.length) {
    fill(list, emptyState({ icon: 'check', title: filter === 'open' ? 'No open tickets' : 'Nothing here', text: 'New reports show up here as soon as they are sent.' }));
    return;
  }
  fill(list, tickets.map((t) => ticketCard(t, () => render(root, ctx))));
}

function when(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function ticketPhotos(ticket) {
  const content = h('div', { class: 'ticket-photos-content' });
  const details = h('details', { class: 'ticket-photos' },
    h('summary', {}, h('span', {}, 'Attached photos'), ` (${ticket.photo_count})`),
    content,
  );
  let loaded = false;
  let loading = false;
  async function load() {
    if (!details.open || loaded || loading) return;
    loading = true;
    fill(content, h('p', { class: 'hint', role: 'status' }, 'Loading…'));
    try {
      const photos = await api.supportTicketPhotos(ticket.id);
      loaded = true;
      fill(content, photos.length ? photos.map(({ image }) => h('img', {
        src: ticketPhotoSrc(image), alt: t('Attached photo'), loading: 'lazy', decoding: 'async',
      })) : h('p', { class: 'hint' }, 'No photos found.'));
    } catch {
      fill(content, h('p', { class: 'hint' }, 'Could not load the attached photos.'),
        btn({ label: 'Try again', small: true, onclick: load }));
    } finally {
      loading = false;
    }
  }
  details.addEventListener('toggle', load);
  return details;
}

function ticketCard(t, reload) {
  const status = h(
    'select',
    { class: 'input ticket-status', 'aria-label': `Status of ticket ${t.id}` },
    Object.entries(STATUS).map(([id, label]) => h('option', { value: id, selected: t.status === id || null }, label)),
  );
  const note = h('textarea', {
    class: 'input ticket-note',
    rows: 2,
    maxlength: 2000,
    placeholder: 'Note for the other admin (not shown to the person)',
    'aria-label': `Note on ticket ${t.id}`,
  });
  note.value = t.admin_note ?? '';
  const save = btn({
    label: 'Save',
    icon: 'check',
    small: true,
    onclick: async () => {
      save.disabled = true;
      try {
        await api.updateSupportTicket(t.id, status.value, note.value);
        toast(`Ticket #${t.id} saved`, 'ok');
        reload();
      } catch (e) {
        toast(errText(e), 'error', 6000);
        save.disabled = false;
      }
    },
  });

  // Where it came from. Values (version, language) stay as they are; words are translated.
  const parts = [
    t.platform === 'web' ? h('span', {}, 'Web') : t.platform === 'desktop' ? h('span', {}, 'PC') : null,
    t.app_version ? h('span', { translate: 'no' }, t.app_version) : null,
    t.lang ? h('span', { translate: 'no' }, t.lang.toUpperCase()) : null,
    t.screen ? h('span', {}, SCREEN[t.screen] ?? t.screen) : null,
    h('span', {}, t.user_id ? 'Signed in' : 'Not signed in'),
  ].filter(Boolean);
  const meta = parts.flatMap((p, i) => (i ? [' · ', p] : [p]));

  return h(
    'article',
    { class: `ticket ticket-${t.status}` },
    h(
      'div',
      { class: 'ticket-head' },
      h('strong', {}, h('span', { translate: 'no' }, `#${t.id}`), ' · ', h('span', {}, CATEGORY[t.category] ?? t.category)),
      h('span', { class: `status ${t.status === 'closed' ? 'off' : 'on'}` }, STATUS[t.status] ?? t.status),
    ),
    h('div', { class: 'ticket-meta' }, icon('clock'), h('span', { translate: 'no' }, when(t.created_at)), ' · ', ...meta),
    // What the person wrote, as they wrote it.
    h('p', { class: 'ticket-message', translate: 'no' }, t.message),
    t.photo_count ? ticketPhotos(t) : null,
    t.contact ? h('p', { class: 'ticket-contact' }, icon('message-circle'), h('span', {}, 'Answer at:'), ' ', h('span', { translate: 'no', class: 'ticket-contact-value' }, t.contact)) : null,
    h('div', { class: 'ticket-actions' }, status, note, save),
  );
}
