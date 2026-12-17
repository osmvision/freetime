-- Visiting a paper town. Only people who chose to show theirs have a row here, and it holds shapes alone: which
-- piece stands on which square. What somebody did, and when, stays on their device.

create table public.towns (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  sheet jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.towns enable row level security;
revoke all on public.towns from public, anon, authenticated;

-- { w, h, cells }, with 0 or [kind, floors, look] in each cell. Nothing else fits, so no words can be passed around.
create function private.is_town_sheet(s jsonb) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  c jsonb;
begin
  if s is null or jsonb_typeof(s) <> 'object' or (select count(*) from jsonb_object_keys(s)) <> 3
    or coalesce(s->>'w' !~ '^\d{1,2}$' or s->>'h' !~ '^\d{1,2}$' or jsonb_typeof(s->'cells') <> 'array', true) then
    return false;
  end if;
  if (s->>'w')::int not between 3 and 24 or (s->>'h')::int not between 3 and 24
    or jsonb_array_length(s->'cells') <> (s->>'w')::int * (s->>'h')::int then
    return false;
  end if;
  for c in select value from jsonb_array_elements(s->'cells') loop
    if c <> '0'::jsonb and c::text !~
      '^\["(house|tree|path|water|cafe|library|cinema|square|field|workshop|greenhouse|arcade)", [1-4], [0-2]\]$' then
      return false;
    end if;
  end loop;
  return true;
end
$$;

-- Shows your town as it is now, or stops showing it (null).
create function public.share_town(p_sheet jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_sheet is null then
    delete from public.towns where user_id = auth.uid();
    return;
  end if;
  if not private.is_town_sheet(p_sheet) then
    raise exception 'this is not a town' using errcode = '22023';
  end if;
  insert into public.towns (user_id, sheet) values (auth.uid(), p_sheet)
  on conflict (user_id) do update set sheet = excluded.sheet, updated_at = now();
end
$$;

-- Somebody's town (null: yours), for the people who can open their card. Null when there is none to see, whatever
-- the reason.
create function public.visit_town(p_user uuid default null) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select t.sheet from public.towns t where t.user_id = coalesce(p_user, auth.uid()) and public.can_see_player(t.user_id)
$$;

create function private.export_my_town() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('town_you_show', (
    select jsonb_build_object('sheet', t.sheet, 'updated_at', t.updated_at) from public.towns t where t.user_id = auth.uid()))
$$;

create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
)) || private.export_my_tower_duels()
  || private.export_my_notes()
  || private.export_my_town();

revoke all on function
  private.is_town_sheet(jsonb), private.export_my_town(), public.share_town(jsonb), public.visit_town(uuid)
from public, anon, authenticated;
grant execute on function
  private.export_my_town(), public.share_town(jsonb), public.visit_town(uuid)
to authenticated;
