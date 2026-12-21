# freetime privacy policy

Last updated: 21 December 2026. In plain words: what freetime stores, where, and how you stay in
control.

freetime is made and run by osmvision and Julien ([Julien-13](https://github.com/Julien-13)). They decide how your data
is used. Write to them at [freetime.cesi@gmail.com](mailto:freetime.cesi@gmail.com).

## The short version

- freetime works **without an account**. In the Windows app, your data then stays on your PC.
- The **web version** works out your ideas on our server: your browser sends it what it needs, and it keeps none of it
  (see "The web version" below).
- The **online profile is optional**. If you sign in, we store the minimum needed for friends and
  messages, in the European Union, and you can export or delete it from the app at any time.
- No ads. Your data is not sold, rented or used to profile you for anyone else.

## On your PC (the Windows app)

Settings, your picks history and ratings, the marks of your stamps (where you pressed, the tilt and
the ink), your paper town, your "not now" answers on Discover ("too long",
"already done", "another time"), your Discover shortcuts, imported Steam games, cached store and
video lists, evening reminders, and friends added by code are stored in your Windows user folders
(`%APPDATA%\freetime`). They never leave your PC unless you send something yourself. "Open data
folder" in Settings shows them; deleting that folder removes them. Next to your history, freetime keeps
its previous version (`history.json.bak`) and, if the file is ever damaged, a copy of it
(`history.json.damaged`): to delete your history by hand, delete these too.
Your town is in `town.json` (in the browser: in its storage), with the same copies beside it. "Delete my town" in Settings
removes them all, and the copy people can visit if this device showed it and you are signed in.

To work, the app contacts these services, and only for what you see on screen:

| Service | Why | What it receives |
| --- | --- | --- |
| Open-Meteo | Weather and the city search | The coordinates of the city you chose, or what you type in the city box |
| OpenStreetMap (Overpass API: overpass-api.de, or overpass.kumi.systems when it is busy) | "Nearby" on an idea, only when you click it | The coordinates of the city you chose and the kind of place (a park, a pool...). Answers are kept on your PC for a month |
| Steam store | Store picks and prices | Your country code |
| Epic Games Store | This week's free games | Your country code |
| Open Trivia Database | The bonus quiz (English), only when you open it | Nothing about you: a plain request for 5 questions |
| YouTube (RSS) | Video picks | The channels in your settings |
| YouTube, with your own API key | Videos for your interests | Your interests and your key |
| freetime's YouTube search (Supabase) | Videos for your interests | Your interests, one at a time, with no account or ID. Results are shared by everyone who likes the same topic |
| GitHub | Checking for a new version (Settings → Updates, can be turned off) | Nothing about you: a plain download of the version list |
| Steam on your PC | "Import my games", only when you click it | Read locally: your game list and playtime. No login data |
| Mistral AI | The assistant with your own API key, only when you write to it | Your messages and a short context: the date, the weather, what you set on Discover, your interests, the ideas on screen and your last few picks |

## The web version

Used in a browser, freetime keeps your settings, history, ratings, quizzes, imported Steam games, town and conversation with the
assistant in that browser's storage. Your own API keys (Steam, YouTube, Mistral) are kept for the tab only. If you sign in, your
session is kept in the browser too. Clearing the site's data removes all of it.

The Windows app works out your ideas on your PC. The web version does it on our server, so your browser sends there:

| What | When |
| --- | --- |
| Your settings, history, ratings, quizzes, Steam game list and the ideas on screen | When you ask for ideas, or use anything that reads or changes them |
| Your history and quizzes only | To count your points, if you are signed in |
| One of your own API keys | Only for what needs it: YouTube when your videos are refreshed, Steam when you import your games, Mistral when you write to the assistant. Otherwise only whether you have set one |
| Your sign-in token | With every request, if you are signed in, to act for your account |
| What you type or choose | When you use it: a message, a post, a city |

The server uses this to answer, then forgets it: it writes none of it to a disk or a log. It contacts the services in the table above for
you. It runs at Render (an American company), on machines in Frankfurt, Germany. Like the host of any website, Render sees your network
address.

## Online profile (only if you sign in)

**What we store**

- From Google: an account ID and your email address. The email is only visible to you and is used
  to run your account. Your real name and Google photo are not copied.
- What you choose to share: display name, avatar icon and color, an optional profile photo, bio,
  status, and your friend tag. A profile photo is stored as a resized square image. You can replace
  or remove it in your profile settings.
- Your friend requests, friendships and blocks.
- Your messages and the conversations you are part of (including the names and memberships of
  private groups), with the reactions you and your friend put
  on them (which emoji, and who). You can edit a message you sent for 15 minutes; it then shows
  "edited", and its earlier versions are kept apart, readable only by the freetime team, so that
  a report can't be emptied by editing. They are deleted with the message or your account.
- Reports you make: the reason, your details, the messages you attach, and for a post of the feed, a copy of its words.
- What the team decided about your posts and your reports: the decision, the reason, the title of the post, and when you read it.
- Rarely, a surprise the freetime team leaves for your account only (shown once when you open the
  app): its words, if any, and when you opened it. It is part of your data export once opened, and
  deleted with your account.
- If you use the free assistant: how many messages you sent today, for the daily limit. Older
  days are deleted.
- For the ranking: your points per day (at most 20), how many tickets you stamped, the badges you
  earned and your best weekly streak. Your history itself is not stored online.
- What you choose to show in the friends' feed (an idea you did, the sentence you wrote about it, your quiz
  score), and your reactions to friends' posts. Friends see a post for 7 days. Posts are deleted
  automatically after 30 days, and you can delete them yourself at any time. By default the app asks each
  time, and nothing is posted unless you say so. When a post is about a Steam game or a YouTube video, the
  app loads its picture from Steam or YouTube, as it does for your own ideas.
- Quiz duels you play with friends: who played, the questions, your answers and the scores.
  Duels older than 30 days no longer show in the app; they are part of your data export, and
  deleted with your account.
- Ticket Tower duels with friends: who played, the run's starting number, when you pressed during the
  round, the scores and the dates. The server also keeps the starting numbers it gave you for new rounds,
  and deletes those older than a day the next time you start one. Duels older than 30 days no longer show
  in the app; they are part of your data export, and deleted with your account. Removing a finished duel
  from your list only hides it on that device. Solo rounds stay on your device.
- Games you play with friends (Four in a row, Draughts, Chess, Torpedoes...): the board, whose turn it
  is and the result, and for Torpedoes where you placed your ships. Games against the computer
  stay on your PC. You can clear a finished game, or all of them, from your list: that hides them
  for you only (the other player keeps theirs); they are deleted with your account. At the end of
  a game, the app shows your record against that friend, counted from these same games.
- Evenings you organise or are invited to: the one or two times, the things to do (up to three),
  your note, who is invited, each guest's answer (which times work, what they'd rather do) and the
  final choice. They show in the app until a few hours after the evening; they are part of your
  data export and deleted with your account. The optional reminder stays on your PC.
- Only if you press "Save to my account" (Settings → On all your devices): a copy of your Discover
  shortcuts, your usual Discover context, your rated picks and your "not now" answers, so another
  device can bring them back. Nothing is sent otherwise. You can delete this copy at any time; it
  is part of your data export and deleted with your account.

**The free assistant**

Signed in and without your own Mistral key, the assistant goes through our server: your messages
and the short context above are forwarded to Mistral AI (France) to write the answer, then
streamed back to you. We don't store the messages or the answers; the conversation is only kept
on your device.

**Problem reports**

"Report a problem" (in Settings) works with or without an account. A report holds what you write,
the way to answer you if you leave one, the app's version, its language and the screen you were
on, any photos you choose to attach, and your account if you are signed in. When you report an answer of
the assistant, that answer is in the text box before you send it. Attached images are
resized and saved with the report. Only the two freetime admins can read reports and their photos. To limit
abuse, your network address is kept as a one-way keyed fingerprint for one day, never in clear.
Closed reports and their photos are deleted after one year. Deleting your account unlinks your reports from it.

**Who sees what**

- Your friends, and people you have a pending request with, see your name, avatar, bio and status.
- Your profile photo follows the same visibility as your avatar.
- Your friends see what you share in the feed, if you were already friends when you shared it, and which
  reactions you gave. Only you see how many reactions your posts got.
- Your friends see your ranking card: points this season, tier, tickets stamped, badges and best
  streak.
- **Only if you turn on "Let people visit your town"**, which is off by default: your friends, and anyone signed in
  if you also turned on "Let others find me", can look at your paper town. Only its shapes are sent (which piece
  stands on which square), never which activities it comes from, or when. Turning it off deletes them.
- **Only if you turn on "Let others find me"** (the same switch as "Show me on the global
  ranking"), which is off by default: anyone signed in sees your name, avatar, tier, points and
  badges on the global ranking and in Meet, sees that you joined recently (the last 14 days, never
  the date), and can send you a friend request. Never your email, bio or status, and only friends
  can message you. Turning it off removes you from both right away.
- In a quiz duel, you and your friend see each other's score. Your answers are never shown to the
  other player.
- In a Ticket Tower duel, your friend sees your round (your tower, and when you pressed) and your score once
  they open the duel, and you see theirs once they have played. Until they open it, they only see that
  you sent one.
- In a game with a friend, you both see the board. In Torpedoes, the other player never sees your
  ships, only where their own shots landed.
- In an evening, the host and every guest see who is invited and each guest's answers. Nobody
  else sees it. The copy made by "Save to my account" is seen by you only.
- Only participants can read a conversation. In groups, members receive messages from the time
  they join. Messages are encrypted in transit and stored
  encrypted on disk by our hosting provider, but they are **not end-to-end encrypted**: the people
  who run freetime could technically access them. We only do so to handle a report you or the other
  person made, or when the law requires it.
- Reports are read only by the freetime team. The reported person is not told who reported them. A post
  you report disappears from your feed, and for a serious reason, from everyone's except its author's, until the team has looked.
  The author is told when a post is hidden or removed, and why. You are told what was decided about your report.

**Where**

Accounts and everything online are stored by Supabase in the European Union (Ireland). The web version runs at Render, in
Germany, and stores nothing. The free assistant's answers are written by Mistral AI, in the European Union. These three work
for us, as our processors. Sign-in goes through Google, under Google's own privacy policy. This website is hosted by GitHub Pages.

**Legal basis**

Running the service you asked for (your account, friends and messages), and our legitimate interest
in keeping the service safe (reports, rate limits, blocking).

**How long**

As long as your account exists. Deleting a message removes it. Deleting your account removes your
login, profile, friendships, blocks, the messages you sent and your assistant count, immediately. Reports are kept for up
to one year after they are handled, with the copy of a reported post but without your name on it. What we told you about a
decision is deleted after one year.

## Your rights

You can, from the app (Settings → Profile):

- **Export your data** as a file (right of access and portability).
- **Edit your profile** (right to rectification).
- **Delete your account** (right to erasure).

For anything else, including objecting to a use of your data, write to
[freetime.cesi@gmail.com](mailto:freetime.cesi@gmail.com), or from the app: Settings → Support → Report a problem (it works
without an account). Both are private. You can also complain to
your data protection authority (in France, the CNIL: https://www.cnil.fr).

## Age

Online profiles are for people aged 15 and over.

## Security

Sign-in happens on Google's page: freetime never sees your Google password. The Windows app keeps your session
in Windows Credential Manager. Every table in the database is protected by access rules that are
tested automatically. If you find a security problem, please report it privately, to the same
address, rather than in a public issue.

## Changes

If this policy changes in a way that matters, the app will tell you before it applies.
