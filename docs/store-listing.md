# Microsoft Store listing

What to paste in Partner Center → Store listings (Descriptions dans le Store), one page per language.

## Français

**Description courte**

Tu as une heure devant toi ? freetime choisit la meilleure chose à en faire : un jeu que tu as déjà, une vidéo, un sport, une recette ou quelque chose de nouveau. Fais-le, tamponne ton ticket, et regarde ta ville grandir.

**Description**

Tu as du temps libre et tu ne sais pas quoi faire ? Dis à freetime combien de temps tu as. Il te propose une idée, une seule, sur un ticket.

Il choisit parmi plus de 200 idées prêtes à l'emploi (sport, cuisine, apprendre, créer, se détendre), tes jeux Steam, des vidéos YouTube à la bonne durée et les jeux gratuits de la semaine chez Epic Games. Il tient compte de ton énergie, de ton budget, de la météo et des gens avec toi.

Tu l'as fait ? Tamponne ton ticket. Il rejoint ton carnet, te fait gagner des badges et débloque des bâtiments pour ta ville en papier.

À PLUSIEURS, SI TU VEUX
Dis à tes amis que tu es libre, invite-les, partage une idée que tu as aimée, visite leur ville. Défie-les au quiz, aux dames, aux torpilles ou à la tour de tickets.

UN ASSISTANT POUR DEMANDER AUTREMENT
Un assistant facultatif répond à tes questions et te propose des idées. Ses réponses sont écrites par une intelligence artificielle (Mistral AI) : elles peuvent contenir des erreurs.

TON TEMPS NE REGARDE QUE TOI
Pas besoin de compte pour t'en servir. Ton historique reste sur ton PC. Pas de publicité, pas de pistage, rien n'est vendu. Le code est public.

La partie en ligne (profil, amis, messages) est facultative et réservée aux personnes de 15 ans et plus. Tu peux signaler ou bloquer quelqu'un à tout moment.

Gratuit. En français et en anglais.

**Fonctionnalités du produit** (une par ligne)

- Une idée choisie pour toi en quelques secondes
- Plus de 200 idées : sport, cuisine, apprendre, créer, se détendre
- Tes jeux Steam et des vidéos à la bonne durée
- Des idées qui suivent la météo de ta ville
- Un carnet de tickets, des badges et un défi chaque semaine
- Une ville en papier qui grandit avec ce que tu fais
- Un quiz et des casse-têtes chaque jour
- Des duels entre amis : quiz, dames, torpilles, tour de tickets
- Mode sombre, texte plus grand et contraste élevé
- Sans compte, sans publicité

**Termes de recherche** (7 au maximum)

temps libre · ennui · idées d'activités · loisirs · quoi faire · quiz entre amis · bien-être

## English

**Short description**

Got an hour? freetime picks the best thing to do with it: a game you already own, a video, a sport, a recipe or something new. Do it, stamp your ticket, and watch your town grow.

**Description**

Free time, and no idea what to do? Tell freetime how long you have. It gives you one idea, just one, on a ticket.

It picks from more than 200 ready-made ideas (sport, cooking, learning, making, relaxing), your Steam games, YouTube videos that fit the time you have and this week's free games at Epic Games. It takes your energy, your budget, the weather and who's with you into account.

Done? Stamp your ticket. It goes in your ticket book, earns you badges and unlocks buildings for your paper town.

TOGETHER, IF YOU LIKE
Tell your friends you're free, invite them, share an idea you loved, visit their town. Challenge them to a quiz, draughts, torpedoes or the ticket tower.

AN ASSISTANT, TO ASK IN YOUR OWN WORDS
An optional assistant answers your questions and suggests ideas. Its answers are written by artificial intelligence (Mistral AI) and can contain mistakes.

YOUR TIME IS YOUR BUSINESS
You don't need an account. Your history stays on your PC. No ads, no tracking, nothing sold. The code is public.

The online side (profile, friends, messages) is optional and for people aged 15 and over. You can report or block someone at any time.

Free. In English and French.

**Product features** (one per line)

- One idea picked for you in seconds
- More than 200 ideas: sport, cooking, learning, making, relaxing
- Your Steam games, and videos that fit the time you have
- Ideas that follow the weather in your city
- A ticket book, badges and a challenge every week
- A paper town that grows with what you do
- A quiz and puzzles every day
- Duels with friends: quiz, draughts, torpedoes, ticket tower
- Dark mode, bigger text and high contrast
- No account needed, no ads

**Search terms** (7 at most)

free time · bored · activity ideas · hobbies · what to do · quiz with friends · wellbeing

## Submission options

**Why the app needs runFullTrust**

freetime is a Win32 desktop app built with Rust and Tauri (WebView2), packaged as MSIX. It needs runFullTrust to run as a normal desktop process. It reads the list of installed Steam games only when the user clicks "Import my games", opens games and videos in their own apps, and keeps the user's history in a local folder. It needs no administrator rights.

**Notes for certification**

The app works without an account: skip the first screen, choose a duration and press Start. The online side (friends, feed, messages) needs a Google sign-in from Settings → Profile. Posts, messages and players can be reported and blocked in the app. The optional assistant uses live generative AI (Mistral AI).
