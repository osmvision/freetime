// Other people's towns, to look at only, and the switch that shows yours. Only shapes travel (rules.js, outline()).

import { api } from '../api.js';
import { btn, errText, h, toast } from '../dom.js';
import { gameWindow } from '../game-window.js';
import { PIECE_NAMES } from './names.js';
import { KINDS, create, fromOutline, outline } from './rules.js';
import { sheetShape } from './screen.js';
import { drawPiece, mountSheet, nightNow } from './sheet.js';
import { deleteTown } from './store.js';

/** What this device last showed. If the server has something else, another device put it there. */
const SHOWN = 'freetime.town.shown';

/** Opens somebody's town, even when there is nothing in it. Yours opens in its own tab. */
export async function visitTown({ id, name, me = false }, ctx) {
  if (me) return ctx.goto('history', { tab: 'town' });
  let answer;
  try {
    answer = await api.visitTown(id);
  } catch (e) {
    toast(errText(e), 'error');
    return;
  }
  const sheet = fromOutline(answer.sheet) ?? create(...sheetShape());
  let view = null;
  const win = gameWindow({ name: `${name}’s town`, iconName: 'building-2', className: 'town-window town-visit', onClose: () => view?.stop() });
  win.card.classList.add('town-art');
  const stage = h('div', { class: 'town-stage town-art' });
  const counts = KINDS.map((k) => [k, sheet.cells.filter((c) => c?.k === k).length]).filter(([, n]) => n);
  win.area.append(stage, h('ul', { class: 'town-tray', 'aria-label': 'In this town' }, counts.map(([k, n]) => h(
    'li',
    { title: PIECE_NAMES[k] },
    drawPiece(k),
    h('span', { class: 'visually-hidden' }, PIECE_NAMES[k]),
    h('span', { class: 'town-count' }, n),
  ))));
  if (!counts.length) win.status.append(h('span', {}, 'Nothing to see here yet.'));
  view = mountSheet(stage, sheet);
  view.setNight(nightNow());
}

/** The switch "Let people visit your town". Nothing is drawn signed out, or while the server doesn't have the towns. */
export async function showSwitch(box, town) {
  const mine = JSON.stringify(outline(town.sheets[0]));
  const send = async (sheet) => {
    await api.shareTown(sheet && JSON.parse(sheet));
    if (sheet) localStorage.setItem(SHOWN, sheet);
    else localStorage.removeItem(SHOWN);
  };
  let shown = null;
  try {
    if (!(await api.accountStatus()).signed_in) return;
    const answer = await api.visitTown(null);
    if (!answer.supported) return;
    const there = fromOutline(answer.sheet);
    shown = there && JSON.stringify(outline(there));
    if (shown && shown !== mine && shown === localStorage.getItem(SHOWN)) {
      await send(mine);
      shown = mine;
    }
  } catch {
    return; // Offline: it catches up next time.
  }
  const act = async (el, sheet, done) => {
    el.disabled = true;
    try {
      await send(sheet);
      toast(done, 'ok');
    } catch (e) {
      toast(errText(e), 'error');
    }
    showSwitch(box, town);
  };
  const check = h('input', { type: 'checkbox', checked: Boolean(shown), onchange: () => (check.checked
    ? act(check, mine, 'People can visit your town')
    : act(check, null, 'Nobody can visit your town any more')) });
  const elsewhere = shown && shown !== mine;
  box.replaceChildren(h(
    'div',
    { class: 'strip town-share' },
    h(
      'div',
      { class: 'strip-text' },
      h('label', { class: 'check' }, check, h('strong', {}, 'Let people visit your town')),
      h('span', {}, 'Your friends, and everyone if your profile is public. They see the buildings, never what you did or when.'),
      elsewhere ? h('span', {}, 'The town they see comes from another device.') : null,
    ),
    elsewhere ? btn({ label: 'Show this one', small: true, onclick: (e) => act(e.currentTarget, mine, 'People can visit your town') }) : null,
  ));
}

/** Deletes your town here, and the one people visit if it came from this device. */
export async function removeTown() {
  const shown = localStorage.getItem(SHOWN);
  if (shown && (await api.accountStatus()).signed_in) {
    const there = fromOutline((await api.visitTown(null)).sheet);
    if (there && JSON.stringify(outline(there)) === shown) await api.shareTown(null);
    localStorage.removeItem(SHOWN);
  }
  await deleteTown();
}
