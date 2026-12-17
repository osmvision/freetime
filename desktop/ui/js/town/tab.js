// The first tab of Town: a still picture of the town, the pieces waiting for a place, and where each landmark came from.

import { btn, categoryIcon, emptyState, errText, h, icon, toast } from '../dom.js';
import { locale } from '../i18n.js';
import { ACTIVITY_NAMES, PIECE_NAMES } from './names.js';
import { LANDMARKS, pieceKey, putAway, tray } from './rules.js';
import { drawPiece, mountSheet, nightNow } from './sheet.js';
import { openTownWindow, sheetShape } from './screen.js';
import { changeTown, openTown } from './store.js';
import { showSwitch } from './visit.js';

export async function renderTown(root, ctx) {
  const again = () => root.isConnected && renderTown(root, ctx);
  let opened;
  if (!root.firstChild) root.append(h('div', { class: 'ghost', style: 'height:420px' }));
  try {
    opened = await openTown(...sheetShape(), () => document.querySelector('.town-window') || again());
    if (!opened.town) throw new Error('This town was made by a newer freetime. Update the app to open it.');
  } catch (e) {
    root.replaceChildren(emptyState({ icon: 'triangle-alert', title: 'Could not open your town', text: errText(e) }));
    return;
  }
  const { town } = opened;
  const open = () => openTownWindow({ onClose: again }).catch((e) => toast(errText(e), 'error'));
  const left = tray(town);
  const waiting = Object.values(left).reduce((sum, list) => sum + list.length, 0);
  const empty = !town.sheets[0].cells.some(Boolean);

  const picture = h('button', { type: 'button', class: 'town-picture town-art', 'aria-label': 'Open your town', onclick: open });
  const view = mountSheet(picture, town.sheets[0], { still: true });
  view.setNight(nightNow());

  const line = empty
    ? 'An empty sheet. Houses, trees, paths and water are yours, as many as you like.'
    : 'Every landmark is something you really did.';
  const sharing = h('div', { class: 'town-sharing' });
  showSwitch(sharing, town);
  root.replaceChildren(
    h(
      'div',
      { class: 'town-tab' },
      h(
        'section',
        { class: 'panel town-main' },
        picture,
        h(
          'div',
          { class: 'town-main-foot' },
          h('p', {}, line),
          btn({ label: empty ? 'Start your town' : 'Open your town', icon: 'building-2', kind: 'primary', onclick: open }),
        ),
        sharing,
      ),
      h(
        'section',
        { class: 'panel town-waiting' },
        h('h2', {}, 'Your landmarks'),
        h('p', { class: 'hint' }, waiting
          ? 'These are waiting for a place in your town.'
          : 'Do something, stamp its ticket, and its landmark is yours.'),
        h('ul', {}, Object.entries(LANDMARKS).map(([activity, k]) => h(
          'li',
          {},
          drawPiece(k),
          h('strong', {}, PIECE_NAMES[k]),
          h('span', { class: 'town-from' }, icon(categoryIcon(activity)), h('span', {}, ACTIVITY_NAMES[activity])),
          left[k].length ? h('span', { class: 'town-count', title: 'Waiting for a place' }, left[k].length) : null,
        ))),
      ),
      standing(town, again),
    ),
  );
}

/** The landmarks on the sheet, with the activity each floor comes from. Each one can be put away from here. */
function standing(town, again) {
  const pieces = new Map(town.earned.map((p) => [pieceKey(p), p]));
  const day = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  const rows = town.sheets[0].cells.flatMap((c, i) => (c?.from ? [{ c, i }] : []));
  if (!rows.length) return null;
  return h(
    'section',
    { class: 'panel town-standing' },
    h('h2', {}, 'In your town'),
    h('ul', {}, rows.map(({ c, i }) => h(
      'li',
      {},
      drawPiece(c.k),
      h(
        'div',
        {},
        h('strong', {}, PIECE_NAMES[c.k]),
        c.from.map((key) => pieces.get(key)).filter(Boolean).map((p) => h(
          'p',
          {},
          h('span', { translate: 'no' }, p.title ?? ''),
          p.title ? ' ' : null,
          h('span', { class: 'figures' }, day.format(new Date(p.ts * 1000))),
        )),
      ),
      town.newer ? null : btn({
        label: 'Put away',
        icon: 'eraser',
        small: true,
        onclick: () => changeTown((t) => putAway(t, 0, i)).then(again, (e) => toast(errText(e), 'error')),
      }),
    ))),
  );
}
