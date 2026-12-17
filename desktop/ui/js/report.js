// The short form to report somebody or something to the freetime team.

import { api } from './api.js';
import { btn, errText, h, toast } from './dom.js';

export const RULES_URL = 'https://osmvision.github.io/freetime/rules.html';
export const REASONS = [
  ['harassment', 'Harassment'],
  ['spam', 'Spam'],
  ['hate', 'Hate'],
  ['sexual', 'Sexual content'],
  ['violence', 'Violence or threats'],
  ['self_harm', 'Self-harm'],
  ['impersonation', 'Pretending to be someone'],
  ['other', 'Something else'],
];

/** `send(reason, details)` files the report; `onDone` runs once it is accepted. */
export function reportForm({ title, send, onDone }) {
  let reason = null;
  const reasons = h('div', { class: 'reasons', role: 'group', 'aria-label': 'Reason' }, REASONS.map(([id, label]) => {
    const b = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => {
      reason = id;
      for (const other of reasons.children) other.setAttribute('aria-pressed', String(other === b));
    } }, label);
    return b;
  }));
  const details = h('input', { class: 'input', type: 'text', maxlength: 500, placeholder: 'What happened? (optional)', 'aria-label': 'Details' });
  return h(
    'div',
    { class: 'report-form' },
    h('strong', {}, title),
    reasons,
    details,
    h(
      'div',
      { class: 'report-foot' },
      btn({
        label: 'Send report',
        icon: 'flag',
        kind: 'primary',
        small: true,
        onclick: async (e) => {
          if (!reason) return toast('Pick a reason first');
          const b = e.currentTarget;
          b.disabled = true;
          try {
            await send(reason, details.value);
            toast('Report sent. Thank you: the freetime team will look at it.', 'ok', 6000);
            onDone();
          } catch (err) {
            b.disabled = false;
            toast(errText(err), 'error', 6000);
          }
        },
      }),
      btn({ label: 'The rules', icon: 'shield', kind: 'quiet', small: true, onclick: () => api.open(RULES_URL).catch((e) => toast(errText(e), 'error')) }),
    ),
  );
}
