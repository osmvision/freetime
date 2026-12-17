# Paper town: from prototype to a real part of freetime

Status: plan, December 2026. The rules (phase 1) and the saving (phase 2) are written; nothing shows yet. Results in section 3. Details phase 5 of [fun-plan.md](fun-plan.md), whose rules all apply.
The prototype is in [prototypes/paper-town](../prototypes/paper-town/TEST.md): 14 neighbour reactions, plain grey shapes.

## In short

- **Houses, trees, paths and water are free, without limit. Landmarks (café, library, cinema...) come from real activities**, one
  for each thing you really did. Nothing is bought, timed, lost or counted against you.
- It lives in **History, as a third tab** beside "Your trips" and "Ticket book", and opens in a window of its own.
- It stays **on the device**. On the web it needs its own storage, because the rest of the saved state goes to the server.
- Six small phases after a test with a few people. The expensive part, the art, comes fifth and only if people come back.

## 1. How pieces are earned

**What the code does today.** Start writes an entry in the history. The ticket book counts it as done *from Start*, until you
answer "didn't do it" (`done()` in `core/src/book.rs`). So a stamp in the book can be taken back. A piece you have already
placed must not be. The history also keeps only its latest 500 entries.

**Rule: one piece when you confirm you did it.** That means you stamped it, rated it, or chose "done, not rated". In the data:
`imprint` is set, or `rating` is 1 or -1, or `skip_rating` is true. Start alone gives nothing, and nothing is shown about it.

| Decision | Why |
| -------- | --- |
| "Not for me" gives the same piece as "Loved it" | Otherwise ratings would stop being honest, and they drive the picks. |
| A longer activity gives no more | A 10-minute walk counts. No reason to lie about time. |
| The same idea gives one piece a day | Pressing Start and "I'm done" ten times should not be a strategy. Other ideas that day count normally. |
| A piece, once given, is never taken back | Rule 2 of the fun plan. Even if you change the answer later. |
| Games, quizzes and Ticket Tower inside freetime give nothing | The town shows what you did away from the screen. A pick from the Game or Video kind does count. |
| No bonus for streaks, badges or the weekly challenge | A bonus for a streak is a punishment for stopping. |

**One landmark for each of the eight kinds.** You always know what you will get, and why. Four exist in the prototype.

| Kind | Landmark | In the prototype | Its own reaction |
| ---- | -------- | ---------------- | ---------------- |
| Food | Café | yes | tables across a square or on a path |
| Learn | Library | yes | a clock when two buildings are near, flags on them |
| Video | Cinema | yes | a carpet and lights along the path |
| Social | Square | yes | joins up; hosts the tables and the screen |
| Sport | Playing field | new | spectators and bunting when houses or trees are beside it |
| Create | Workshop | new | a cart and signs along the path |
| Chill | Greenhouse | new | flowers spill onto the eight squares around it |
| Game | Arcade | new | a sign that lights up the neighbours at night |

[fun-plan.md](fun-plan.md) lists two or three pieces for some kinds. Start with one: eight shapes to learn and draw, not fifteen.
Building up a landmark uses a second one of the same kind. Putting it away gives everything back to the tray. Each one remembers
where it comes from: "From: Pasta aglio e olio, 12 December".

**People with a history, on day one.** Everything the ticket book counts as done gives its piece, if it is confirmed or more than
14 days old (after that, freetime no longer asks how it went). This once, the generous rule is right: the book already shows
those stamps. The pieces wait in the tray and **the town starts empty**. Building it for you would use up every surprise.

**A brand new user** sees an empty sheet, one dotted square and the four free pieces. No locked slots, no grey padlocks, no
"0 of 8". The first landmark appears after the first stamp, which says so: "A café for your town".

## 2. Earned or free

The user enjoyed a prototype where everything was free. If it all has to be earned, a new user gets an empty toy. If it is all
free, the town has nothing to do with your life, and it is only one more game.

**Recommendation: one town, four free kinds, eight earned ones.** I measured it with simulated players (400 sessions of 120
presses each, close together, as people tend to build):

| Available pieces | Neighbours answer | Reactions that can be found |
| ---------------- | ----------------- | --------------------------- |
| All 8 of the prototype | 72% of presses | 14 |
| The 4 free ones only | 72% | 11 |
| The 4 free ones and one café, one library, one cinema | 72% | 14 |

So the fun of the prototype does not depend on the landmarks. The free pieces carry it, and landmarks add to it. Simulated players
cannot say whether it *feels* the same, so phase 0 tests exactly this.

**Rejected: a separate "free sheet" where everything is unlocked.** It would make the earned town the poorer of the two, and it
means two towns to explain. If phase 0 shows that people miss the landmarks, the first fix is to give every new town one of
each, not to add a mode.

## 3. The second minute, and what is missing

The same simulation shows the problem. Sessions with a reaction never seen before: 100% in presses 1 to 30, 95% in 31 to 60,
then 70% and 50%. One press changes three squares or more only 15% of the time (3 to 12% for less tidy players).

The town does not have to last an hour. It has to give **two good minutes each time you come back from something real**.

- **Rarer, bigger chains.** Five patterns that need a plan, always caused by the same thing, never by luck:
  *market street* (a straight street of five squares with four buildings on it: awnings all along), *ring road* (a path that
  closes on itself: a small tram goes round), *regatta* (a lake of six with a lighthouse: sails on every square), *cabin*
  (a wood of nine: a cabin and smoke in the middle), *fair* (a square touching three different landmarks: bunting across them all).
- **Life.** People walk on streets that lead somewhere, smoke rises from some chimneys, and one cat sleeps on the roof of a
  terrace and moves when you build next to it. It is worked out from the town when drawn, never saved, and has no needs.
  At most 12 walkers. It stops when the window is hidden.
- **What you found.** A page of small drawings of the reactions seen so far. No total and no empty slots: those turn it into homework.
- **Removing on touch.** "Put away" becomes a tool at the end of the tray, for every device. Long press, right click and Delete stay.
- **Towers hiding what is behind.** Two answers: a tall piece turns to tracing paper when the pointer or cursor is on the square
  behind it, and a "Fold flat" button lowers everything so you see the plan and can press any square. Four floors stays the maximum.

Targets, checked by the simulation: a new reaction in at least 85% of sessions in presses 61 to 90, and three squares or more on
at least 20% of presses. If a pattern never appears in the simulation, it is too hard: change it or drop it.

**Measured with the final rules** (`supabase/tests/town.test.mjs`, the same simulated player, 400 sessions of 120 presses):

| Available pieces | New reaction, presses 61 to 90 | Three squares or more | Targets |
| ---------------- | ------------------------------ | --------------------- | ------- |
| The 8 kinds of the prototype, old rules | 70% | 15% | neither |
| All 12 kinds, 14 x 8 | 89.0% | 20.4% | both, the second by a hair |
| All 12 kinds, 7 x 15 (phone) | 90.0% | 20.6% | both, the second by a hair |
| The 4 free ones and a café, a library, a cinema | 71% | 16% | **neither** |
| The 4 free ones only | 63.5% | 15.9% | **neither** |

- The targets are met when every landmark can be placed, and **missed with the pieces most people will have** in their first weeks.
  There the new patterns help little. A real answer would be more reactions between free pieces, or a landmark of each kind for
  every new town (section 2). To decide with what the people test shows.
- The second target needed one change of rule: the greenhouse's flowers reach the eight squares around it, like the clock and the
  arcade, not four (18.9% before). It also counts the arcade's light. If that shows only at night, a day town is at 17.7%:
  **the sign must be drawn lit by day too**.
- The five patterns, in sessions with the 4 free kinds / all 12 kinds: market street 4% / 0.5%, ring road 1.3% / never, regatta 10% /
  never (0.2% in 2,000 sessions), cabin 24% / 1.3%, fair impossible / 81%. All five are kept: each one appears. The simulated
  player has no plan, so these say what happens by accident. The ring road is the rarest; only people can tell if it is too hard.

## 4. Where it lives

**"Town" takes the place of "History" in the menu**, and opens on your town, with "Badges" and "History" as its other tabs.
The tab shows a still picture of your town, the pieces waiting in the tray and the list described below.
"Open your town" opens the play window, with the frame that the games share (`desktop/ui/js/game-window.js`).

Why a window: the sheet needs the height, above all on a phone with its bottom bar, and the arrows, Enter and Delete must not
clash with the page. Every press is saved at once, so closing it by accident costs nothing.

**From a stamp.** The stamping window already lists what a stamp brought. It gains one line, "A café for your town", with a quiet
"Place it" button. Done and Escape still close it: the town never sits between you and the end of an activity. Discover gets
nothing new, and there is no notification or dot on the menu.

**Fit with DESIGN.md.** White paper with navy and lavender shades in place of the prototype's greys. No red: the one red belongs to
the main action. Amber becomes "the colour of a lit window", flat, without glow or blur; DESIGN.md gets that one rule.

**Themes.** Day paper in the light theme, night paper in the dark theme. In the light theme the lights also come on in the evening,
by your clock. The night button changes it until you close the window. High contrast adds outlines to every shape.

**Reduced motion.** Pieces appear finished, the lights come on together, walkers and the tram stand still. Checked in JS too.
**Sound.** Through `play/sound.js` only, with the app's one switch. The prototype starts with sound on; freetime does not. If you
have never answered, the first piece asks once, as the first stamp does.

**Keyboard.** As in the prototype: arrows, Enter, Delete, Ctrl+Z, 1 to 9 for the tray. Single letters work only while the sheet has
the focus (WCAG 2.1.4).
**Screen readers** hear the square, the piece and its reactions as you move, and also get the town as a list in the tab, street by street ("Café, two floors, tables outside. From: Pasta...").
Each line can put its piece away. This is a real second way to use it, not a description of a picture.

## 5. Data

- **Desktop:** `town.json` in the data folder, next to `history.json`. "Open data folder" in Settings already shows it.
- **Web:** its own key, `freetime.web.town.v1`. This matters: everything under `freetime.web.v1` is posted to our server with
  every call (`web-api.js`), so a town saved there would leave the device.

**Who decides what.** `core/src/town.rs` gets one pure function, `earned(history)`, used by both desktop and web. On the web the
server already receives the history for each call, so nothing new is sent. The rules, the file format and its checks stay
in `town/rules.js`, the only place that understands a town. On desktop, Rust reads and writes the text without interpreting it.

**Format**

```json
{ "version": 1,
  "dayOne": true,
  "earned": [{ "id": "idea:pasta", "ts": 1765540000, "kind": "food", "title": "Pasta aglio e olio", "day": "2025-12-12" }],
  "found": ["arch", "lanterns"],
  "sheets": [{ "w": 14, "h": 8, "cells": [0, ["house", 2, 0], ["cafe", 1, 0, ["idea:pasta|1765540000"]]] }] }
```

`dayOne` says that the activities from before the town have given their pieces. `day` keeps "one a day" true when an earlier
activity is confirmed after a later one of the same day.

`earned` only ever grows, by adding what is new in the history (same `id` and `ts`: same piece). So the limit of 500 history
entries no longer matters, and "Bring them here" in Settings (preferences from another device) cannot count the same activity twice. Reactions are never
saved: they are worked out from the cells.

**Limits.** A square stays at least 44 px, so a sheet does not grow or zoom. When it is full you add another, up to 12, like pages
of a book. A sheet keeps the shape it was made with. At most 5,000 earned pieces with their title, then the oldest lose
their title (never their id and time, which stop them from being given twice); 1 MB for the file, kept the same way.

Damage, old files, export and deletion:

- `History::load` used to replace a file it cannot read with an empty history. The town must not do that. It writes to a temporary file
  and renames it, keeps the previous version as `town.bak.json`, and sets a damaged file aside (`town.damaged.json`, then
  `town.damaged-2.json`...) instead of overwriting it. (Since 0.7, `History` does much the same; the town uses its helper, `store.rs`.)
- Two windows or tabs: a write says which text it started from, and is refused if the file has changed since. The change is then made
  again on the new text (`town/store.js`), so neither window undoes the other.
- The web version keeps the same three texts, under the town key and the same key with `.bak` and `.damaged`.
- The history only keeps 500 entries, so the pieces must be asked for **after each stamp or rating**, not only when the town opens.
- `version` goes up by one for each change, with a small tested function for each step. A file from a newer freetime opens to look at
  and is never written over.
- The prototype's saved town is not imported: it belongs to a page outside the app.
- Web: "Export local data" in Settings must include the town key. Desktop: the file itself.
- "Start again" clears one sheet after asking, can be undone, and gives every landmark back.
- "Delete my town", in Settings, removes the file and its backup. The text must say that opening the town again gives back the
  pieces still in your history.
- Deleting an account changes nothing here, since nothing is online. `docs/privacy.md` gets one sentence saying so.

**Sharing.** First, a picture you save or send yourself, made like the other share cards. No titles on it.
**Visiting.** From the ranking or a player's card, for the people who can open that card. Showing your own town is opt-in, and
only its shapes are sent, never titles or dates. A town that isn't shown looks like an empty one.

## 6. What we keep from the prototype

| File | What happens |
| ---- | ------------ |
| `rules.js` (317 lines) | Kept. Becomes a module; gains four landmarks, five big patterns, the tray count and the new format. |
| `test/rules.test.mjs`, `test/sessions.mjs` | Kept and extended. The simulation becomes a test with the targets of section 3. |
| `screen.js` | The ideas are kept (wave outwards, paint by dragging, a press goes where you aim, undo by stroke). The code is rewritten on `dom.js`, `i18n.js` and `game-window.js`. |
| `sound.js`, `style.css`, `test/browser.mjs` | Moved into `play/sound.js`, one section of `styles.css`, and `e2e/tests/town.spec.js`. |
| `art.js` | Recoloured for phase 3, thrown away at the art phase, as planned. |
| The prototype folder | Deleted when phase 3 is merged. |

**The art: our own flat SVG cut-outs, readable at 53 px wide, in day, night and high contrast.**

| Piece | States to draw |
| ----- | -------------- |
| House | 1 to 4 floors; alone, or left, middle and right of a terrace; 3 tops for the tallest |
| Joining houses; trees | arch, bridge between towers, fence, lighthouse; 2 sizes of 3 trees, in a wood, with lanterns, in blossom |
| Path | 16 ways to connect, 3 surfaces; lamps, bench, small roundabout |
| Water; garden | 16 ways to connect, bridge in 2 directions, jetty in 4, boat, fountain, lilies; 3 gardens |
| 8 landmarks | 2 heights, 3 looks, and how each changes with its reaction |
| 5 big patterns; life | awnings, tram and rails, sails, cabin, bunting; 3 walkers, smoke, cat (asleep, sitting, jumping) |

Connections, shadows and colours are made by code from parts, so this is about 60 drawings, not hundreds.

## 7. Phases

Each phase has its own branch and can be merged alone. Every one keeps the checklist of the pull request template.

**Phase 0: test before building** (branch `paper-town`, prototype only)
- Add a switch to the prototype: only the free pieces, then a café after a few minutes. Run [TEST.md](../prototypes/paper-town/TEST.md)
  with 3 to 5 people. One person who loved it, and who asked for it, is a good sign but not the test.
- By hand: listen to the sounds, which nobody but the user has heard, and try a real phone.
- Main risk: testing only friends who want to be kind. **Stop if** fewer than 3 in 5 are still placing at two minutes.

**Phase 1: the rules, final** (`town-rules`) No visible change.
- `desktop/ui/js/town/rules.js`: module, four landmarks, five patterns, format, tray count, `load` and `upgrade`.
- Tests: one example of every reaction and its removal, damaged and newer files, the simulation targets.
- By hand: nothing to see yet. Main risk: rules that look clever in tests and that nobody notices.
- **Stop if** the targets of section 3 cannot be met without random rewards: the toy is then too thin for an app.

**Phase 2: earning and saving** (`town-earned`) No visible change.
- `core/src/town.rs`, commands to read and write the file, the web key, the export.
- Tests: each way to confirm, "didn't do it" afterwards, same idea twice in a day, more than 500 entries, preferences brought from
  another device, a cut-off write. On the web, a test that **no request contains the town**.
- By hand: the app closed in the middle of a change. Main risk: losing a town.
- **Stop if** any test can lose a placed piece. No screen is built on it until that is fixed.

**Phase 3: your town in the app** (`town-screen`) First visible version, with the simple shapes in the app's colours.
- The tab, the window, "Put away", tracing paper, "Fold flat", the list, French, "Delete my town", `DESIGN.md`, `privacy.md`.
- Tests: e2e with mouse, touch and keyboard at 1280x720, 940x640 and 390x844; reload; all themes; reduced motion; no overflow in French.
- By hand: a screen reader from empty sheet to ten pieces; an old laptop with a full sheet.
- Main risk: a big new screen that pulls freetime away from its one answer. **Stop if** people open the town *instead of*
  picking something to do: then it stays small, without phases 5 and 6.

**Phase 4: from the stamp to the town** (`town-stamp`)
- The line and button in the stamping window, "From:" on each landmark, the day-one tray.
- Tests: e2e from Start to a placed café; someone with 300 past activities; someone new.
- By hand: is the end of an activity still quick? Main risk: the stamp, which works well, becomes a step too long.
- **Stop if** testers skip the stamp to reach the town: remove the button and keep the line.

**Phase 5: life and the real art** (`town-art`) The expensive one.
- Draw **one street first** (house, path, tree, café, walkers) and show it to the same kind of testers beside the simple shapes.
- Tests: screenshots of every state in the three looks; a full sheet drawn within the same limits as today.
- By hand: can you name every piece at phone size? Main risk: pretty pieces that no longer read at 53 px, and slower presses.
- **Stop if** people do not prefer the new street, or do not return to their town a week later. The simple shapes are then the style.

**Phase 6: more sheets and a picture to share** (`town-share`)
- Tests: the limit of sheets, the picture without any title, sizes. By hand: send one to a friend.
- Main risk: storage growing. **Stop if** nobody has filled a first sheet.

## 8. What I am unsure about

- **Whether free pieces alone feel as good.** The numbers say yes. Only people can say it.
- **Whether anyone returns after a week.** The prototype can only show the first minutes.
- **Sound.** It carries much of the pleasure, and in freetime it is off until you say yes.
- **Day one with hundreds of pieces.** It may feel like a gift or like a chore. If it is a chore, show only a few at a time.

## Questions for you

1. **Should cafés, cinemas and the other landmarks come only from real activities, while houses, trees, paths and water stay free?**
   Recommended: yes. You can play at any time, and the town still tells what you did.
2. **If you already have a history, should all your past activities give their pieces on the first day?**
   Recommended: yes, waiting in the tray, with an empty sheet so that you build it yourself.
3. **Is a third tab in History, next to the ticket book, the right place?**
   Recommended: yes. A menu item of its own would say that the town matters more than finding something to do.
4. **Will you run the two-minute test with 3 to 5 people before we build it into the app?**
   Recommended: yes. You loved it, which is the best reason to check it with people who don't know you made it.
