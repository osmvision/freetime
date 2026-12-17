// Opens and saves the town: town.json on the desktop, its own key in the browser. Every change is made on what is
// really saved, so two windows never undo each other, and it is on the disk before the screen hears about it.

import { api } from '../api.js';
import { addEarned, load, newTown, save } from './rules.js';

/** The last town read or written, with its text: reading it again costs nothing while it hasn't changed. */
let last = null;
let size = { w: 14, h: 8 };
/** How long opening waits for the new pieces. On the web the server counts them, and it can be slow or asleep. */
const PATIENCE = 250;
let queue = Promise.resolve();

function inTurn(work) {
  const next = queue.then(work, work);
  queue = next.catch(() => {});
  return next;
}

/**
 * What is saved now: { text, state, town }. `text` is null when no file stands there (none yet, or a damaged one
 * that was just set aside), and so is `town` when there is none to show. States: see openTown.
 */
async function current() {
  const { town: text, backup } = await api.readTown();
  if (last && text === last.text) return last;
  if (text !== null) {
    const { state, town } = load(text);
    if (state !== 'damaged') return { text, state, town };
    if (!(await api.setTownAside(text))) return current(); // someone changed it just now
  }
  // A missing town with a backup was being put right when freetime closed: "Delete my town" removes both.
  const before = backup === null ? null : load(backup);
  if (before?.town) return { text: null, state: before.state === 'newer' ? 'newer' : 'restored', town: before.town };
  return { text: null, state: text === null && backup === null ? 'new' : 'lost', town: null };
}

async function change(work) {
  for (let tries = 0; tries < 10; tries++) {
    const now = await current();
    if (now.state === 'newer') return now.town;
    const town = work(now.town ?? newTown(size.w, size.h));
    if (town === now.town && now.text !== null) return town;
    const text = save(town);
    if (await api.writeTown(now.text, text)) {
      last = { text, state: 'ok', town };
      return town;
    }
  }
  throw new Error('Your town is open somewhere else. Try again.');
}

/**
 * Opens the town and adds the pieces earned since last time. `w` and `h`: the shape of a first sheet.
 * Resolves to { state, town, counted }:
 * - 'new': a first town. 'ok': the saved one.
 * - 'restored': the file was damaged, this is the save before it. 'lost': damaged, with nothing to go back to: a new
 *   town, with the pieces still in the history. The damaged file is kept aside in both cases.
 * - 'newer': from a newer freetime, to look at only. `town` is null if it can't even be shown.
 * `counted` is false when the new pieces aren't there yet. A slow answer is added when it comes, and `onMore(town)` is
 * called if it brought something; without any (the web version, offline), they come next time.
 * Rejects when the file can't be read at all: there is a town, so don't show an empty one.
 */
export function openTown(w = 14, h = 8, onMore = null) {
  return inTurn(async () => {
    size = { w, h };
    const { state, town } = await current();
    if (state === 'newer') return { state, town, counted: false };
    const asked = api.townEarned(!town?.dayOne).catch(() => null);
    const pieces = await Promise.race([asked, new Promise((done) => setTimeout(done, PATIENCE, undefined))]);
    const opened = await change((t) => (pieces ? addEarned(t, pieces) : t));
    if (pieces === undefined) {
      asked.then((late) => late && inTurn(async () => {
        const town = await change((t) => addEarned(t, late));
        // Compared with what this caller was given: another one may have added the same pieces just before.
        if (town.earned.length !== opened.earned.length) onMore?.(town);
      })).catch(() => {}); // not added: they come next time
    }
    return { state, town: opened, counted: !!pieces };
  });
}

/**
 * Makes one change and saves it: changeTown((town) => place(town, 0, i, 'house')). Resolves to the town as saved,
 * which may also hold what another window did, so always draw that one. `work` can run more than once, and
 * returns the town it was given when there is nothing to do. Rejects when it can't be saved: nothing changed then.
 */
export function changeTown(work) {
  return inTurn(() => change(work));
}

/** Deletes the saved town. What you did still gives its landmarks to the next one. */
export function deleteTown() {
  return inTurn(() => api.deleteTown());
}
