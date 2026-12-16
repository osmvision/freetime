-- Ticket Tower duels: you play a round, then a friend plays exactly the same one (phase 4 of
-- docs/fun-plan.md).
--
-- A round is a starting number (the seed) and a list of presses. The "tower-duels" Edge Function
-- replays the presses with the very rules the app ships (logic.js) and computes the score: nobody
-- sends a score, and the functions that save one answer to the service role only.
--
--   1. tower_round_begin: the server picks the seed. A duel can only be made from your latest round,
--      once, within 15 minutes: nobody chooses an easy seed.
--   2. tower_duel_create: your replayed round becomes a duel with a friend.
--   3. tower_duel_open: your friend gets the seed, your round (the ghost) and the score to beat, and
--      from then on has 10 minutes to play. Before that, they only see that there is a duel.
--   4. tower_duel_play: their replayed round, once. Both scores then show.
--
-- Only between friends, never across a block; one duel going per pair, at most 5 started by you at
-- once and 30 rounds a day. A duel nobody opens within 7 days is over.
--
-- This migration only adds. The one existing thing it touches is export_my_data, which keeps
-- everything it returned and gains 'tower_duels' and 'tower_rounds'.

-- The rounds the server started: what a duel can be made from. Nobody reads it through the API.
create table public.tower_rounds (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seed bigint not null check (seed between 0 and 4294967295),
  rules smallint not null check (rules > 0),
  used boolean not null default false,
  created_at timestamptz not null default now()
);
create index tower_rounds_user on public.tower_rounds (user_id, id desc);

-- What the live updates carry: nothing here helps the opponent before they play. The scores are
-- filled in together, at the end.
create table public.tower_duels (
  id uuid primary key default gen_random_uuid(),
  challenger uuid not null references public.profiles (id) on delete cascade,
  opponent uuid not null references public.profiles (id) on delete cascade,
  -- RULES_VERSION of logic.js: both rounds are played and replayed with the same rules.
  rules smallint not null check (rules > 0),
  -- 'open' until the opponent played ('done') or said no ('declined'), or the challenger took it
  -- back ('cancelled'). Expiry is computed, see tower_duel_expired.
  status text not null default 'open' check (status in ('open', 'done', 'declined', 'cancelled')),
  challenger_score integer check (challenger_score >= 0),
  opponent_score integer check (opponent_score >= 0),
  -- When the opponent got the seed and the ghost.
  opened_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check (challenger <> opponent),
  check ((status = 'done') = (challenger_score is not null)),
  check ((status = 'done') = (opponent_score is not null))
);
create index tower_duels_challenger on public.tower_duels (challenger, created_at desc);
create index tower_duels_opponent on public.tower_duels (opponent, created_at desc);

-- Each player's round, kept apart so the live updates of `tower_duels` never carry the seed, the
-- presses or a score to beat.
create table public.tower_runs (
  duel_id uuid not null references public.tower_duels (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seed bigint not null check (seed between 0 and 4294967295),
  -- The ticks of the drops, checked by the rules before they get here.
  presses jsonb not null check (jsonb_typeof(presses) = 'array' and jsonb_array_length(presses) <= 200),
  score integer not null check (score >= 0),
  height integer not null check (height >= 0),
  perfects integer not null check (perfects >= 0),
  created_at timestamptz not null default now(),
  primary key (duel_id, user_id)
);

alter table public.tower_rounds enable row level security;
alter table public.tower_duels enable row level security;
alter table public.tower_runs enable row level security;

-- Players see their own duels (needed for live updates); every change goes through the functions.
create policy "see your own tower duels" on public.tower_duels
  for select to authenticated using ((select auth.uid()) in (challenger, opponent));

revoke all on public.tower_rounds, public.tower_duels, public.tower_runs from anon, authenticated;
grant select on public.tower_duels to authenticated;

-- An open duel is over 10 minutes after the opponent opened it, or after 7 days if they never did.
create function public.tower_duel_expired(d public.tower_duels) returns boolean
language sql stable set search_path = ''
as $$
  select d.status = 'open' and case
    when d.opened_at is null then d.created_at < now() - interval '7 days'
    else d.opened_at < now() - interval '10 minutes'
  end
$$;

-- The duel `p_user` is about to open or play, locked; refused unless it's their turn.
create function private.tower_turn(p_user uuid, p_duel uuid) returns public.tower_duels
language plpgsql volatile security definer set search_path = ''
as $$
declare
  d public.tower_duels;
begin
  select * into d from public.tower_duels where id = p_duel for update;
  if p_user is null or d.id is null or p_user not in (d.challenger, d.opponent) then
    raise exception 'no such duel' using errcode = 'P0002';
  end if;
  if p_user = d.challenger or d.status = 'done' then
    raise exception 'you already played this duel' using errcode = '23505';
  end if;
  if not public.are_friends(d.challenger, d.opponent) or public.is_blocked(d.challenger, d.opponent) then
    raise exception 'you can only play with your friends' using errcode = 'P0002';
  end if;
  if d.status <> 'open' or public.tower_duel_expired(d) then
    raise exception 'this duel is over' using errcode = '22023';
  end if;
  return d;
end
$$;

-- ---------------------------------------------------------------- for the Edge Function only

-- Starts a round that can become a duel: the server picks the seed.
create function public.tower_round_begin(p_user uuid, p_rules integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  new_seed bigint := floor(random() * 4294967296)::bigint;
begin
  -- Serializes the limit below for this player.
  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no such player' using errcode = 'P0002';
  end if;
  delete from public.tower_rounds where user_id = p_user and created_at < now() - interval '1 day';
  if (select count(*) from public.tower_rounds where user_id = p_user) >= 30 then
    raise exception 'that''s 30 duel rounds in a day: come back tomorrow' using errcode = '54000';
  end if;
  insert into public.tower_rounds (user_id, seed, rules) values (p_user, new_seed, p_rules);
  return jsonb_build_object('seed', new_seed, 'rules', p_rules);
end
$$;

-- Makes a duel from `p_user`'s latest round, replayed by the rules. Returns the duel's id.
create function public.tower_duel_create(
  p_user uuid, p_opponent uuid, p_seed bigint, p_rules integer,
  p_presses jsonb, p_score integer, p_height integer, p_perfects integer
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  r public.tower_rounds;
  new_id uuid;
begin
  if p_user is null or p_opponent is null or p_user = p_opponent
     or not public.are_friends(p_user, p_opponent) or public.is_blocked(p_user, p_opponent) then
    raise exception 'you can only challenge your friends' using errcode = 'P0002';
  end if;
  perform 1 from public.profiles where id = p_user for update;
  select * into r from public.tower_rounds where user_id = p_user order by id desc limit 1;
  if r.id is null or r.used or r.seed <> p_seed or r.rules <> p_rules then
    raise exception 'a duel starts from your latest duel round: play a new one' using errcode = '22023';
  end if;
  if r.created_at < now() - interval '15 minutes' then
    raise exception 'this round is too old to send: play a new one' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.tower_duels d
    where d.status = 'open' and not public.tower_duel_expired(d)
      and ((d.challenger = p_user and d.opponent = p_opponent) or (d.challenger = p_opponent and d.opponent = p_user))
  ) then
    raise exception 'you already have a tower duel going with this friend' using errcode = '23505';
  end if;
  if (select count(*) from public.tower_duels d
      where d.challenger = p_user and d.status = 'open' and not public.tower_duel_expired(d)) >= 5 then
    raise exception 'you have 5 tower duels waiting already: let your friends play first' using errcode = '54000';
  end if;

  update public.tower_rounds set used = true where id = r.id;
  insert into public.tower_duels (challenger, opponent, rules) values (p_user, p_opponent, p_rules) returning id into new_id;
  insert into public.tower_runs (duel_id, user_id, seed, presses, score, height, perfects)
  values (new_id, p_user, p_seed, p_presses, p_score, p_height, p_perfects);
  return new_id;
end
$$;

-- Gives the opponent the seed, the ghost and the score to beat, and starts their 10 minutes. Opening
-- it again within that time gives the same answer (the app may have been closed), never more time.
create function public.tower_duel_open(p_user uuid, p_duel uuid, p_rules integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.tower_duels := private.tower_turn(p_user, p_duel);
  r public.tower_runs;
begin
  if d.rules <> p_rules then
    raise exception 'this duel was made with other rules and can''t be played any more' using errcode = '0A000';
  end if;
  if d.opened_at is null then
    update public.tower_duels set opened_at = now() where id = d.id returning * into d;
  end if;
  select * into r from public.tower_runs where duel_id = d.id and user_id = d.challenger;
  return jsonb_build_object(
    'seed', r.seed, 'rules', d.rules, 'ghost', r.presses, 'score_to_beat', r.score,
    'play_before', d.opened_at + interval '10 minutes'
  );
end
$$;

-- The seed and rules to replay `p_user`'s round with, if they may still send it.
create function public.tower_duel_load(p_user uuid, p_duel uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.tower_duels := private.tower_turn(p_user, p_duel);
begin
  if d.opened_at is null then
    raise exception 'open this duel before playing it' using errcode = '22023';
  end if;
  return (select jsonb_build_object('seed', r.seed, 'rules', d.rules)
          from public.tower_runs r where r.duel_id = d.id and r.user_id = d.challenger);
end
$$;

-- Saves the opponent's replayed round and ends the duel. Everything is checked again, under a lock.
create function public.tower_duel_play(p_user uuid, p_duel uuid, p_presses jsonb, p_score integer, p_height integer, p_perfects integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d public.tower_duels := private.tower_turn(p_user, p_duel);
  theirs public.tower_runs;
begin
  if d.opened_at is null then
    raise exception 'open this duel before playing it' using errcode = '22023';
  end if;
  select * into theirs from public.tower_runs where duel_id = d.id and user_id = d.challenger;
  insert into public.tower_runs (duel_id, user_id, seed, presses, score, height, perfects)
  values (d.id, p_user, theirs.seed, p_presses, p_score, p_height, p_perfects);
  update public.tower_duels set status = 'done', challenger_score = theirs.score, opponent_score = p_score, finished_at = now()
  where id = d.id;
  return jsonb_build_object('score', p_score, 'height', p_height, 'perfects', p_perfects, 'their_score', theirs.score, 'status', 'done');
end
$$;

-- ---------------------------------------------------------------- for players

-- Says no to a duel (the opponent) or takes it back (the challenger), until the opponent opens it.
create function public.drop_tower_duel(p_duel uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  d public.tower_duels;
begin
  select * into d from public.tower_duels where id = p_duel for update;
  if me is null or d.id is null or me not in (d.challenger, d.opponent) then
    raise exception 'no such duel' using errcode = 'P0002';
  end if;
  if d.status <> 'open' or d.opened_at is not null or public.tower_duel_expired(d) then
    raise exception 'this duel can''t be dropped any more' using errcode = '22023';
  end if;
  update public.tower_duels set status = case when me = d.opponent then 'declined' else 'cancelled' end, finished_at = now()
  where id = d.id;
end
$$;

-- Your tower duels of the last 30 days (and every open one), with the other player. `state`:
-- 'your_turn', 'waiting' (for them), 'done', 'declined', 'cancelled' or 'expired'. `play_before`:
-- until when it can be played, while it's open. `their_score` only once both played. `record`: all
-- your finished tower duels with this person. Someone you blocked (or who blocked you) is left out.
create function public.my_tower_duels() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(x.item order by x.rank, x.at desc), '[]'::jsonb)
  from (
    select
      jsonb_build_object(
        'id', d.id,
        'challenger', d.challenger = auth.uid(),
        'other', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'avatar_icon', p.avatar_icon, 'avatar_color', p.avatar_color),
        'state', s.state,
        'rules', d.rules,
        'opened', d.opened_at is not null,
        'play_before', case when s.state in ('your_turn', 'waiting')
                         then coalesce(d.opened_at + interval '10 minutes', d.created_at + interval '7 days') end,
        'my_score', (select r.score from public.tower_runs r where r.duel_id = d.id and r.user_id = auth.uid()),
        'their_score', case when d.challenger = auth.uid() then d.opponent_score else d.challenger_score end,
        'record', (
          select jsonb_build_object(
            'wins', count(*) filter (where o.mine > o.theirs),
            'draws', count(*) filter (where o.mine = o.theirs),
            'losses', count(*) filter (where o.mine < o.theirs))
          from (
            select case when e.challenger = auth.uid() then e.challenger_score else e.opponent_score end as mine,
                   case when e.challenger = auth.uid() then e.opponent_score else e.challenger_score end as theirs
            from public.tower_duels e
            where e.status = 'done'
              and ((e.challenger = d.challenger and e.opponent = d.opponent) or (e.challenger = d.opponent and e.opponent = d.challenger))
          ) o
        ),
        'created_at', d.created_at,
        'finished_at', d.finished_at
      ) as item,
      case s.state when 'your_turn' then 0 when 'waiting' then 1 else 2 end as rank,
      coalesce(d.finished_at, d.created_at) as at
    from public.tower_duels d
    join public.profiles p on p.id = case when d.challenger = auth.uid() then d.opponent else d.challenger end
    cross join lateral (
      select case
        when public.tower_duel_expired(d) then 'expired'
        when d.status <> 'open' then d.status
        when d.opponent = auth.uid() then 'your_turn'
        else 'waiting'
      end as state
    ) s
    where auth.uid() in (d.challenger, d.opponent)
      and not public.is_blocked(d.challenger, d.opponent)
      and coalesce(d.finished_at, d.created_at) > now() - interval '30 days'
    order by rank, at desc
    limit 50
  ) x
$$;

-- Both rounds of a finished duel, to show the two towers side by side. Null until then, and for
-- anyone who isn't one of its players.
create function public.tower_duel_runs(p_duel uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'seed', mine.seed,
    'rules', d.rules,
    'mine', jsonb_build_object('presses', mine.presses, 'score', mine.score, 'height', mine.height, 'perfects', mine.perfects),
    'theirs', jsonb_build_object('presses', theirs.presses, 'score', theirs.score, 'height', theirs.height, 'perfects', theirs.perfects)
  )
  from public.tower_duels d
  join public.tower_runs mine on mine.duel_id = d.id and mine.user_id = auth.uid()
  join public.tower_runs theirs on theirs.duel_id = d.id and theirs.user_id <> auth.uid()
  where d.id = p_duel and d.status = 'done'
    and auth.uid() in (d.challenger, d.opponent)
    and not public.is_blocked(d.challenger, d.opponent)
$$;

-- ---------------------------------------------------------------- live updates

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tower_duels') then
      alter publication supabase_realtime add table public.tower_duels;
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------- your data (tower duels added)

-- Your own side only: their score once the duel is done, never their presses.
create function private.export_my_tower_duels() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'tower_duels', coalesce((select jsonb_agg(jsonb_build_object(
                     'other', case when d.challenger = auth.uid() then d.opponent else d.challenger end,
                     'you_challenged', d.challenger = auth.uid(), 'status', d.status, 'rules', d.rules,
                     'their_score', case when d.challenger = auth.uid() then d.opponent_score else d.challenger_score end,
                     'your_round', (select jsonb_build_object('seed', r.seed, 'presses', r.presses, 'score', r.score,
                                                              'height', r.height, 'perfects', r.perfects, 'created_at', r.created_at)
                                    from public.tower_runs r where r.duel_id = d.id and r.user_id = auth.uid()),
                     'opened_at', d.opened_at, 'created_at', d.created_at, 'finished_at', d.finished_at) order by d.created_at)
                   from public.tower_duels d where auth.uid() in (d.challenger, d.opponent)), '[]'::jsonb),
    'tower_rounds', coalesce((select jsonb_agg(jsonb_build_object('seed', t.seed, 'rules', t.rules, 'sent', t.used, 'created_at', t.created_at) order by t.id)
                    from public.tower_rounds t where t.user_id = auth.uid()), '[]'::jsonb)
  )
$$;

-- Replaced in one step, so it is never missing and keeps its owner and grants: the definition of
-- 20261121140000_match_presence.sql, plus the last line.
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
)) || private.export_my_tower_duels();

-- ---------------------------------------------------------------- function grants

revoke all on function
  public.tower_duel_expired(public.tower_duels),
  private.tower_turn(uuid, uuid),
  public.tower_round_begin(uuid, integer),
  public.tower_duel_create(uuid, uuid, bigint, integer, jsonb, integer, integer, integer),
  public.tower_duel_open(uuid, uuid, integer),
  public.tower_duel_load(uuid, uuid),
  public.tower_duel_play(uuid, uuid, jsonb, integer, integer, integer),
  public.drop_tower_duel(uuid), public.my_tower_duels(), public.tower_duel_runs(uuid),
  private.export_my_tower_duels()
from public, anon, authenticated;
grant execute on function
  public.tower_round_begin(uuid, integer),
  public.tower_duel_create(uuid, uuid, bigint, integer, jsonb, integer, integer, integer),
  public.tower_duel_open(uuid, uuid, integer),
  public.tower_duel_load(uuid, uuid),
  public.tower_duel_play(uuid, uuid, jsonb, integer, integer, integer)
to service_role;
grant execute on function
  public.drop_tower_duel(uuid), public.my_tower_duels(), public.tower_duel_runs(uuid),
  private.export_my_tower_duels()
to authenticated;
