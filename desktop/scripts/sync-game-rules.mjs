// Copies the game rules from the app to the Edge Functions, which check online moves and replay
// Ticket Tower rounds with exactly the same code. Run after editing desktop/ui/js/play/rules.js or
// desktop/ui/js/tower/logic.js:
//   node desktop/scripts/sync-game-rules.mjs
// (tests in supabase/tests fail while a copy differs).
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const copies = [
  ['desktop/ui/js/play/rules.js', 'supabase/functions/games/rules.js'],
  ['desktop/ui/js/tower/logic.js', 'supabase/functions/tower-duels/logic.js'],
];
for (const [from, to] of copies) {
  copyFileSync(join(root, from), join(root, to));
  console.log(`${from} copied to ${to}`);
}
