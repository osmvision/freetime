// What the freetime team decided about a post or a report of yours, shown once when the app opens.

import { api } from './api.js';
import { btn, errText, h, icon, toast } from './dom.js';
import { REASONS, RULES_URL } from './report.js';

const TEXT = {
  post_hidden: ['Your post is hidden for now', 'It was reported, so your friends stopped seeing it automatically. We will look at it and tell you.'],
  post_removed: ['Your post was removed', 'It was reported. We looked at it, and it goes against the rules. Your friends no longer see it.'],
  post_back: ['Your post can be seen again', 'It was reported and hidden for a while. We looked at it, and it can stay.'],
  warning: ['A warning about the rules', 'You were reported. We looked at it, and it goes against the rules. If it happens again, we can close your account.'],
  report_removed: ['The post you reported was removed', 'We looked at it, and it goes against the rules. Thank you for telling us.'],
  report_kept: ['The post you reported stays', 'We looked at it, and it doesn’t go against the rules. You still won’t see it.'],
  report_gone: ['The post you reported is gone', 'It was already deleted when we looked at it.'],
  report_warned: ['We gave a warning', 'We looked at your report about a person, and it goes against the rules. Thank you for telling us.'],
  report_closed: ['Your report about a person is closed', 'We looked at it, and didn’t find anything against the rules. You can still block them.'],
};

export async function checkNotices() {
  let notices;
  try {
    notices = (await api.myNotices()).filter((n) => TEXT[n.kind]);
  } catch {
    return; // Signed out or offline: they wait for next time.
  }
  if (notices.length) show(notices);
}

function show(notices) {
  const previousFocus = document.activeElement;
  const reasons = Object.fromEntries(REASONS);
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    previousFocus?.focus?.();
    api.noticesSeen(notices.at(-1).id).catch(() => {}); // not saved: shown again next time
  };
  const onKey = (e) => e.key === 'Escape' && close();
  const ok = btn({ label: 'OK', kind: 'primary', small: true, onclick: close });
  const card = h(
    'section',
    { class: 'quiz notices', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'notices-title' },
    h('div', { class: 'coupon-head' }, h('span', { id: 'notices-title' }, 'From the freetime team'), h('button', { type: 'button', class: 'quiz-close', 'aria-label': 'Close', onclick: close }, icon('x'))),
    h(
      'div',
      { class: 'quiz-body' },
      notices.map((n) => h(
        'article',
        {},
        h('h3', {}, TEXT[n.kind][0]),
        n.title ? h('p', { class: 'notice-post', translate: 'no' }, n.title) : null,
        h('p', {}, TEXT[n.kind][1]),
        h('p', { class: 'hint' }, 'Reason given:', ' ', h('span', {}, reasons[n.reason] ?? n.reason)),
      )),
      h('p', { class: 'hint' }, 'You think we got it wrong? Write to us from Settings → Support, and a person will look again.'),
      h(
        'div',
        { class: 'quiz-end-actions' },
        ok,
        btn({ label: 'The rules', icon: 'shield', kind: 'quiet', small: true, onclick: () => api.open(RULES_URL).catch((e) => toast(errText(e), 'error')) }),
      ),
    ),
  );
  const backdrop = h('div', { class: 'quiz-backdrop' }, card);
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey);
  ok.focus();
}
