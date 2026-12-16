# Putting tower duels live

The server side of phase 4 of the [fun plan](fun-plan.md): a friend plays exactly the same Ticket Tower
run as you. One migration, one new Edge Function. Nothing here has been applied to the live project.

## What it adds

**Migration** `supabase/migrations/20261122120000_tower_duels.sql`

| New | What for | Who reads it |
| --- | -------- | ------------ |
| `tower_duels` | Who plays, the rules version, the status, both scores once it's over | Its two players; live updates |
| `tower_runs` | Each round: seed, presses, score | Nobody directly |
| `tower_rounds` | The rounds the server started, kept for a day or so | Nobody directly |
| `my_tower_duels`, `tower_duel_runs`, `drop_tower_duel` | The list, the two finished towers, decline or cancel | Signed-in players, their own duels |
| `tower_round_begin`, `tower_duel_create`, `tower_duel_open`, `tower_duel_load`, `tower_duel_play` | Seeds and scores | The Edge Function only (`service_role`) |

**Edge Function** `tower-duels`. It is separate from `games`, so deploying it cannot break a game in progress.
It replays the presses with `logic.js`, a copy of the app's own file, and computes the score.

## How a duel goes

1. `begin`: the server picks the seed. The app plays it.
2. `create`: the app sends the presses to a friend. The seed must be the one of the player's latest round,
   not used yet, and at most 15 minutes old. So nobody picks an easy seed, and no score is ever sent.
3. `open`: the friend gets the seed, the ghost and the score to beat, and has 10 minutes to play. Until
   then they only see that there is a duel. The ghost needs the presses while they play, so hiding them
   until the end is not possible; giving them only once the clock runs stops a week of practice on the run.
4. `play`: one round only. Both scores then show, and the two towers can be drawn.

Limits: friends only, never across a block, one open duel per pair, 5 open duels sent, 30 rounds a day, and 7
days to open a duel. Other rules versions are refused: an app that is too old gets "Update freetime to play this."

## It changes nothing that exists

The test "the migration only adds, the export keeps everything, and the undo steps restore it all" in
`supabase/tests/rls.test.mjs` compares every function, table, column, index, constraint, policy, trigger,
right and row before and after the migration. One thing differs: the body of `public.export_my_data()`,
which must include the new data.

It is replaced with `create or replace`, starting from its latest definition (`20261121140000_match_presence.sql`),
rather than renamed and wrapped as earlier migrations did. It stays the same function, with the same signature,
owner, grants and security mode, and is never missing, so released apps keep calling it. The test also checks
that its answer is the same as before, plus `tower_duels` and `tower_rounds`.

If another migration changes `export_my_data()` before this one is applied, start again from that newer
definition, here and in the undo script.

## Steps

Do them in this order, from an up-to-date `main`, with the Supabase CLI linked to the project.

1. Run the tests: `cd supabase/tests && npm ci && npm test`.
2. Make sure a recent backup exists (Supabase dashboard, Database, Backups).
3. Check that only this migration is waiting: `supabase migration list`, then `supabase db push --dry-run`.
4. Apply it: `supabase db push`.
5. Deploy the function straight away: `supabase functions deploy tower-duels`. `supabase/config.toml` already
   turns `verify_jwt` off for it, as for `games`: the function checks the session itself. It needs no secret.

Recent versions of the CLI take the project on each command (`--remote=<project ref>`); older ones use the linked
project. Check with `supabase db push --help`, and read which project the dry run names before applying.

The repository does not say how earlier migrations were applied. If it was with the dashboard's SQL editor, run the
whole file there in one go, then `supabase migration repair --status applied 20261122120000`.

Between steps 4 and 5, the list works but starting a duel answers "Tower duels aren't available yet. Try again later."

The app can be released before or after. On a server without the migration, `api.towerDuels()` answers
`supported: false`, and the live connection does not ask for the new table.

## Check it

With two test accounts that are friends, A and B:

1. "Export my data" on an app that is already released still works, for A.
2. A plays a duel round and sends it. B sees a duel, without a score. A sees it as waiting.
3. B opens it, plays, and both see the same two scores.
4. With both apps open, the list changes by itself when B plays. This is the one part the local tests cannot cover.
5. In the SQL editor, this answers no rows (nobody but the Edge Function may write a score):

   ```sql
   select routine_name, grantee from information_schema.routine_privileges
   where routine_name in ('tower_round_begin', 'tower_duel_create', 'tower_duel_open', 'tower_duel_load', 'tower_duel_play')
     and grantee in ('PUBLIC', 'anon', 'authenticated');
   ```

6. The logs of `tower-duels` show no error.

## Undo it

To stop duels but keep the data, delete the function: `supabase functions delete tower-duels`. Starting and playing then
answer "aren't available yet".

To remove everything, delete the function, then run this in the SQL editor. **It deletes all tower duels.** The test
above runs this very script and checks that the database is back exactly as it was.

```sql
-- undo 20261122120000_tower_duels.sql
begin;

-- The export first, exactly as in 20261121140000_match_presence.sql.
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
));

drop function private.export_my_tower_duels();
drop function public.my_tower_duels();
drop function public.tower_duel_runs(uuid);
drop function public.drop_tower_duel(uuid);
drop function public.tower_duel_play(uuid, uuid, jsonb, integer, integer, integer);
drop function public.tower_duel_load(uuid, uuid);
drop function public.tower_duel_open(uuid, uuid, integer);
drop function public.tower_duel_create(uuid, uuid, bigint, integer, jsonb, integer, integer, integer);
drop function public.tower_round_begin(uuid, integer);
drop function private.tower_turn(uuid, uuid);
drop function public.tower_duel_expired(public.tower_duels);
drop table public.tower_runs;
drop table public.tower_duels; -- also leaves the live updates
drop table public.tower_rounds;

commit;
```

Then `supabase migration repair --status reverted 20261122120000`.
