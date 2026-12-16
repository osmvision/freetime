# freetime fun plan: stamp it, stack it, build your town

Status: in progress, December 2026, after version 0.6.2. Builds on [engagement-plan.md](engagement-plan.md)
(ticket book, badges, challenges) and [games-plan.md](games-plan.md) (games, sound, duels).

## Goal

freetime is useful, and it already has a lot to play and collect. What it lacks is *pleasure in the
hand*: the moments that should feel great are nearly silent. This plan makes one loop satisfying from
end to end:

> Get an idea with a bit of suspense, do it for real, **stamp it yourself**, and watch **your own
> paper town** grow. While you're there, challenge a friend to a one-minute game.

## What feels flat today

| Moment | What happens now |
| ------ | ---------------- |
| "I'm done" | One strip replaces another. No stamp, sound or movement. |
| "Loved it" | A short message. |
| The ticket book | It is already stamped when you open it. The stamp was earned at Start, out of sight. |
| A badge, a full set, the weekly challenge | They change quietly inside the book. |
| "Surprise me" | Grey placeholders, then a normal ticket. On desktop it ignores the time, company and budget you chose. |
| Sound | Off by default, and the switch is only in the board-game window. |

The good news: the VALIDATED and VOID stamps, the tear, the sound engine (`play/sound.js`) and the game
animations (`play/fx.js`) already exist. Phases 1 and 2 mostly reuse them in the right places.

## Rules every phase follows

The eight rules of the [games plan](games-plan.md) still apply: no dark patterns, works offline, strict
CSP, French text, keyboard, 44 px targets and reduced motion. Five are added:

1. **Never in the way.** Every effect can be skipped with a click or a key, and none delays an answer by
   more than 2 seconds.
2. **Nothing is lost.** No stamp, badge or building disappears because of an update, a missed day or a
   skipped question.
3. **No luck to chase.** No near misses, random rewards or rarity odds. You always know what you get and why.
4. **Dragging is optional.** Anything you can drag also works with a plain click and with the keyboard.
   Keyboard support alone is not enough (WCAG 2.5.7).
5. **Reduced motion is checked in JS too.** The global CSS rule does not stop `element.animate()` or
   canvas, so both check `reducedMotion()` from `dom.js`.

## Phases at a glance

| Phase | What | Server change | Size | Version |
| ----- | ---- | ------------- | ---- | ------- |
| 0 | Repairs: "Skip" keeps the stamp, "Surprise me" respects your choices | none | S | 0.7 |
| 1 | Stamp it yourself | none | M | 0.7 |
| 2 | Departure board for "Surprise me" | none | S | 0.7 |
| 3 | Ticket Tower: solo, and two players on one keyboard | none | M | 0.7 |
| 4 | Tower duels with a friend | 1 migration, 1 function | M–L | 0.7 |
| 5 | Paper town | none | L, prototype first | to decide |

Each phase ships on its own. Version 0.7 improves what everyone does on every visit, so it comes first.

---

## Phase 0: Repairs

Branches: `fix-skip-keeps-stamp` (in progress), then `fix-surprise-choices`.

- **"Skip" keeps the stamp.** After "I'm done", "Skip" is saved as "didn't do it" and removes the stamp.
  It must mean "done, not rated". Phase 1 edits the same code, so this is merged first.
- **"Surprise me" respects your choices on desktop.** The web version already sends them (`web-api.js`).
  The desktop version uses `Request::for_now()`: 60 minutes, alone, cheap. Pass the current request from
  `discover.js` through `api.js` to `surprise` in `desktop/src/commands.rs`, so both behave the same.
- **Web cache.** `web/build.mjs` skips `js/play/` and `js/puzzles/`, so a change made only there does not
  renew the offline cache. Include subfolders before phase 3 adds a game.

**Done when**: one test covers each repair, and fails without it.

---

## Phase 1: Stamp it yourself

Branch: `stamp-it`. This is the signature moment, the one people show to a friend.

### 1.1 The moment

1. You press "I'm done". The ticket slides to the centre and the room dims a little.
2. A heavy rubber stamp follows your pointer, with a shadow that shows its height.
3. Press and hold: it lowers and takes ink, for 600 ms at most. Release: **thud**. The ticket squashes and
   springs back, and the desk jolts by 3 px.
4. The ink is wet and glossy, then dries in a second. The mark is **yours**: its place, its tilt and how
   heavy the ink is.
5. Rate it: a conductor's punch bites a hole next to "Loved it" or "Not for me". "Skip" punches nothing.
6. The ticket flies into its place in the book. If it earned a badge, a full set or the weekly challenge,
   that lands as a second stamp.

A plain click or Enter stamps at once in a good position. Arrow keys move the stamp first, and Escape
leaves without stamping. After three stamps, a "Quick stamp" option appears.

### 1.2 How it works

- **New module** `desktop/ui/js/stamp.js`: a focus-safe overlay, modelled on the one in `surprise.js`.
- **The imprint** is four small numbers: x, y, tilt, ink. They are kept with the history entry as an
  optional field in `core/src/history.rs`, so older files still load. `book.js` draws the same mark forever.
- **Start becomes lighter.** Today Start already stamps VALIDATED, which would spoil the moment. It becomes
  a small punched hole, and VALIDATED is kept for "I'm done".
- **Counting does not change.** A pick still counts from Start, as today, so nobody loses progress. If you
  never press "I'm done", the book shows the normal printed stamp.
- **New badge or full set**: compare `api.book()` before and after.
- **Sounds**, added to `SOUNDS` with no audio files: stamp, punch, paper, press.

### 1.3 Sound

Sound stays off until you say yes. The first stamp asks once, "Turn sound on?", and the answer covers the
whole app. The same switch is added to Settings.

### 1.4 Buttons that press

Main buttons sink by 2 px and come back with a small spring, everywhere. CSS only, plus a soft click when
sound is on.

**Done when**: stamping works with a mouse, touch and the keyboard; the mark is the same after a restart on
desktop and web; reduced motion shows the finished mark at once; a screen reader hears "Stamped"; and an e2e
test goes from Start to the book.

---

## Phase 2: Departure board for "Surprise me"

Branch: `departure-board`.

- The ticket turns into a split-flap airport board. Letters clatter through **real idea titles already on
  screen**, slow down, and lock onto the pick. The ticket then prints out below.
- Under 2 seconds in total. A click, Enter or Escape jumps to the result.
- It never stops "just next to" a better idea: that is a slot machine trick, and rule 3 forbids it.
- Files: new `desktop/ui/js/board.js`, `surprise()` in `discover.js`, `styles.css`, one "flap" sound.
- Reduced motion: the title appears at once. Screen readers hear only the final title.

**Done when**: the pick matches the chosen time, company and budget, the board can be skipped, and long
French titles fit on a 390 px phone.

---

## Phase 3: Ticket Tower

Branch: `ticket-tower`. A one-minute, one-button game. Tickets slide from side to side; press to drop one on
the pile. Whatever hangs over the edge is torn off, so the next ticket is narrower. A perfect drop chimes a
little higher each time, and five in a row make the ticket wider again.

### 3.1 Why this game

- Anyone understands it in three seconds, and it works with one key, one finger or one click.
- It needs no physics engine and no library, only a small canvas. The idea of stacking blocks is a classic;
  the look, the name and the sounds are ours.
- It is **exactly repeatable**. The same starting number and the same presses always give the same tower,
  which makes fair duels possible in phase 4.

### 3.2 How it works

- `desktop/ui/js/tower/logic.js`: pure rules with whole numbers and a fixed 60 steps per second. Input:
  the starting number and the list of presses. Output: the tower and the score. No drawing, no clock.
- `desktop/ui/js/tower/screen.js`: the clock, the keys, sound and the shared `gameWindow()` frame. `lastRun()` gives
  the seed and the presses of the last solo round, for phase 4.
- `desktop/ui/js/tower/draw.js`: the canvas. It reads the state of the rules and never changes it.
- Score: one point for each ticket, two when it is perfect.
- A round ends when you miss, or after 60 seconds.
- **Modes**: solo, with your best score kept on the device, and **two players on one keyboard**, side by
  side with one key each.
- **The end**: the tower scrolls from bottom to top, then one real idea with "Try it", like every other
  game. "Play again" stays, but nothing restarts by itself.
- Reduced motion: no camera shake or falling pieces. The sliding ticket *is* the game, so it stays, and an
  optional slower speed is kept out of duels.

**Done when**: the same presses give the same score in a Node test on the rules, a round is smooth on a
modest laptop, and the game can be played with the keyboard alone.

---

## Phase 4: Tower duels

Branch: `tower-duels`. Built like the quiz duels, which already have invitations, live updates, a 7-day limit
and blocking.

### 4.1 The duel

1. You start a duel round, play it and send it to a friend. The server picks its starting number, so nobody
   can choose an easy one; an ordinary solo round cannot be sent.
2. Your friend gets **exactly the same run**, at any time in the next 7 days, with your tower rising as a
   pale ghost beside theirs. They see your score only when they open it, and then have 10 minutes to play.
3. Both towers are then shown side by side, with "Rematch".

Wins go into the head-to-head record. There is no public ranking for this game.

### 4.2 Fair scores

The app sends the **list of presses**, not the score. The server replays them with the same `logic.js` and
computes the score itself, as it already does for board-game moves. This stops invented scores. It does not
stop a robot that presses perfectly, which is one more reason to keep duels between friends.

### 4.3 Server

- Migration `…_tower_duels.sql`: one table for the duel (players, scores once it's over, status), one for the
  rounds (starting number, presses), kept apart as `duel_answers` is, so live updates never carry them, and
  one for the starting numbers the server gave out.
- Players read only their own duels, and every change goes through functions that check friendship and
  blocks. Runs are limited in length and in number.
- The rules are copied by `sync-game-rules.mjs`, with the same "copies must match" test.
- Included in "Export my data" and "Delete my account", and described in [privacy.md](privacy.md).
- An older app shows "update freetime to play this".

### 4.4 Later: play at the same time

Both towers start on the same countdown and you see your friend's presses as they happen. The two towers
never touch, so a slow connection only delays the picture and cannot change the result. It needs a new live
channel between two players, so decide after seeing how normal duels are used.

**Done when**: two test accounts can finish a duel, an edited run is refused, a stranger can read nothing,
and the tests in `supabase/tests` cover all three.

---

## Phase 5: Paper town

Branch: `paper-town`. The long-term reason to come back: a small pop-up world that shows what you really did.

### 5.1 The idea

- Every finished activity gives you **one piece** to place, chosen by its kind. You can always see why you
  have it: "From: Pasta aglio e olio, 12 December".

| Kind | Pieces |
| ---- | ------ |
| Food | bakery, café, market stall |
| Sport | pitch, climbing wall, pool |
| Create | workshop, theatre |
| Learn | library, observatory |
| Social | square, bandstand |
| Chill | garden, pond, bench |
| Video | cinema |
| Game | arcade |

- **Paths, trees and plain houses are free and unlimited**, so a newcomer can play right away.
- **Neighbours react.** Two houses join with an arch. A closed ring of houses becomes a garden. A café next
  to a square puts tables out. Nobody tells you: you discover it.
- Lights come on in the evening, following your clock.
- Pieces can be moved or put away at any time. Nothing decays, gets sad or waits for you.

### 5.2 Prototype first

Draw plain grey shapes, about 10 neighbour rules, the stamp sound, and nothing else. Then give it to a few
people without explaining it. **If they don't keep placing pieces for two minutes by themselves, stop here**
and keep phases 1 to 4. The art is the expensive part, so it comes after this test.

### 5.3 How it works

- `desktop/ui/js/town/rules.js` (pure, tested) and `town/screen.js`.
- **Art**: our own flat paper cut-outs in SVG, in the colours of [DESIGN.md](../DESIGN.md).
  [IsoCity](https://github.com/victorqribeiro/isocity) (MIT) is a useful reference for placing pieces on a
  grid. Its 3D-looking tiles do not fit the ticket style.
- **Storage**: on the device. Earned pieces are saved separately from the history, which keeps only the
  latest 500 entries: otherwise old buildings would disappear.
- **A good start**: the history you already have gives pieces on the first day.
- **Sharing**: a picture you save or send yourself, drawn like the existing share cards. Visiting a
  friend's town would need the server: later, and opt-in.
- Keyboard: arrows move, Enter places, Delete puts away. Screen readers get a list view of the town.

---

## Settled: "the fun happens off-screen"

The first rule of the engagement plan says that fun inside the app must not replace doing things. Phases 1,
2 and 5 respect it: real activities feed them. Ticket Tower is fun on the screen only. Decided in
December 2026: it is allowed, with limits. Rounds of one minute, no automatic restart, no daily duty, and a real idea at the end of each round. Board
games already follow the same compromise.

## Ideas kept for later

- **Crumple and throw**: "Not this one" becomes a paper ball that you flick into "Too long", "Already done"
  or "Another time". Fun and useful, but it should not make refusing better than starting.
- **Mix Lab**: combine "rain" and "kitchen" to discover "pancake contest". Simple code, but it needs
  hundreds of funny recipes written in two languages.
- **Stamp Drop**: matching stamps merge in a box.
  [Matter.js](https://github.com/liabru/matter-js) (MIT) would do the physics. Try it only if Ticket Tower
  is popular.

Left out: scratch cards and slot reels (lottery language), confetti on every click (it stops meaning
anything), a pet that gets sad, and anything that needs Steam.

## How we'll know it works

This plan adds no tracking or usage statistics. Before each release, watch three to five people use it
without help:

- **Phase 1**: do they smile, or stamp a second time just to feel it?
- **Phase 2**: do they press "Surprise me" again, or skip the board? If most skip it, shorten it.
- **Phases 3 and 4**: do they ask for a rematch?
- **Phase 5**: the two-minute test above.

## Licences

Phases 1 to 5 need **no new library and no downloaded sound or picture**. If that changes, check the licence
on the resource's own page first, prefer MIT, ISC or CC0, and credit it. Do not copy code from
`pokemon-cards-css`: it is GPL-3.0.

## Order and progress

1. Phase 0: "Skip" keeps the stamp, **done** (#64). "Surprise me" and the web cache ship with phases 2 and 1.
2. Phase 1: **in progress** (`stamp-it`).
3. Phase 2: **done** (`departure-board`), with the desktop half of phase 0: "Surprise me" follows your time, company,
   budget and mood.
4. Phase 3: **done** (`ticket-tower`): solo, slower speed and two players on one keyboard.
5. Phase 4: **in progress** (`tower-duels`). The server side is written and tested, and not live yet: see
   [tower-duels-release.md](tower-duels-release.md). The screens are built too (`tower-duel-screens`): they stay
   hidden until the server has the duels.
6. Phase 5: **in progress** (`paper-town`): prototype, then decide.

Decided in December 2026: one release, 0.7, once all of this is done and tried by hand. The sounds still need to be
heard on real speakers.
