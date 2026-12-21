-- What happens after a report. The author of a post learns that it was hidden or removed, and why; whoever reported learns
-- what was decided. Never who reported. Admins also get the reports about people and messages, and can send a warning.

create table public.notices (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('post_hidden', 'post_removed', 'post_back', 'warning',
                                     'report_removed', 'report_kept', 'report_gone', 'report_warned', 'report_closed')),
  reason text not null,
  title text not null default '',
  post_id bigint references public.posts (id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index notices_waiting on public.notices (user_id, id) where seen_at is null;
create unique index notices_hidden_once on public.notices (post_id) where kind = 'post_hidden';
alter table public.notices enable row level security;
revoke all on public.notices from public, anon, authenticated;

create function public.my_notices() returns table (id bigint, kind text, reason text, title text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select n.id, n.kind, n.reason, n.title, n.created_at from public.notices n
  where n.user_id = auth.uid() and n.seen_at is null order by n.id limit 20
$$;

create function public.notices_seen(p_last bigint) returns void
language sql security definer set search_path = ''
as $$
  update public.notices set seen_at = now() where user_id = auth.uid() and id <= p_last and seen_at is null
$$;

-- As before, and the author is told when the report hides the post from everyone.
create or replace function public.report_post(p_post bigint, p_reason text, p_details text default '') returns void
language plpgsql security definer set search_path = ''
as $$
declare
  post public.posts;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  -- One at a time per person, so that the limit below holds.
  perform 1 from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.post_reports where post_id = p_post and reporter = auth.uid()) then
    return;
  end if;
  select * into post from public.posts where id = p_post;
  if post.id is null or post.author = auth.uid() or not private.can_see_post(post) then
    raise exception 'post not found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.post_reports where reporter = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too many reports in an hour' using errcode = '54000';
  end if;
  insert into public.post_reports (post_id, reporter, author, reason, details, title, note)
  values (post.id, auth.uid(), post.author, p_reason, btrim(coalesce(p_details, '')), post.title, post.note);
  if p_reason in ('hate', 'sexual', 'violence', 'self_harm')
     and not exists (select 1 from public.post_reports where post_id = post.id and status = 'kept') then
    insert into public.notices (user_id, kind, reason, title, post_id)
    values (post.author, 'post_hidden', p_reason, post.title, post.id)
    on conflict do nothing;
  end if;
end
$$;

-- As before, and everyone concerned is told.
create or replace function public.decide_reported_post(p_report bigint, p_remove boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  the_report public.post_reports;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into the_report from public.post_reports where id = p_report and status = 'open' for update;
  if the_report.id is null then
    return;
  end if;
  with decided as (
    update public.post_reports set status = case when p_remove then 'removed' else 'kept' end, decided_at = now()
    where status = 'open' and (id = p_report or post_id = the_report.post_id)
    returning reporter, reason, title
  )
  insert into public.notices (user_id, kind, reason, title)
  select reporter, case when the_report.post_id is null then 'report_gone' when p_remove then 'report_removed' else 'report_kept' end, reason, title
  from decided where reporter is not null;
  if the_report.post_id is null then
    return;
  end if;
  if the_report.author is not null and (p_remove or exists (
    select 1 from public.notices where post_id = the_report.post_id and kind = 'post_hidden'
  )) then
    insert into public.notices (user_id, kind, reason, title)
    values (the_report.author, case when p_remove then 'post_removed' else 'post_back' end, the_report.reason, the_report.title);
  end if;
  -- "It is hidden" is out of date for an author who hasn't read it yet.
  update public.notices set seen_at = now() where post_id = the_report.post_id and seen_at is null;
  if p_remove then
    delete from public.posts where id = the_report.post_id;
  end if;
end
$$;

-- ---------------------------------------------------------------- reports about people and their messages

alter table public.reports add column decided_at timestamptz;

-- What is waiting for an admin, oldest first, with only the messages that were attached. Who reported is not shown.
create function public.reported_people() returns table (
  id bigint, reason text, details text, name text, messages jsonb, created_at timestamptz
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select r.id, r.reason, r.details, p.display_name,
      (select coalesce(jsonb_agg(m.body order by m.id), '[]'::jsonb) from public.messages m where m.id = any (r.message_ids)),
      r.created_at
    from public.reports r join public.profiles p on p.id = r.target
    where r.status = 'open' order by r.created_at, r.id limit 100;
end
$$;

create function public.decide_reported_person(p_report bigint, p_warn boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  the_report public.reports;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.reports set status = case when p_warn then 'actioned' else 'dismissed' end, decided_at = now()
  where id = p_report and status = 'open' returning * into the_report;
  if the_report.id is null then
    return;
  end if;
  insert into public.notices (user_id, kind, reason)
  values (the_report.reporter, case when p_warn then 'report_warned' else 'report_closed' end, the_report.reason);
  if p_warn then
    insert into public.notices (user_id, kind, reason) values (the_report.target, 'warning', the_report.reason);
  end if;
end
$$;

-- ---------------------------------------------------------------- export and clean-up

create function private.export_my_notices() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('notices', coalesce(
    (select jsonb_agg(jsonb_build_object('kind', n.kind, 'reason', n.reason, 'title', n.title, 'created_at', n.created_at, 'seen_at', n.seen_at) order by n.id)
     from public.notices n where n.user_id = auth.uid()), '[]'::jsonb))
$$;

create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
)) || private.export_my_tower_duels()
  || private.export_my_notes()
  || private.export_my_town()
  || private.export_my_post_reports()
  || private.export_my_notices();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    perform cron.schedule('delete-old-reports', '37 4 * * *',
      $job$delete from public.reports where status <> 'open' and coalesce(decided_at, created_at) < now() - interval '1 year'$job$);
    perform cron.schedule('delete-old-notices', '47 4 * * *',
      $job$delete from public.notices where created_at < now() - interval '1 year'$job$);
  end if;
end
$$;

revoke all on function
  private.export_my_notices(), public.my_notices(), public.notices_seen(bigint),
  public.reported_people(), public.decide_reported_person(bigint, boolean)
from public, anon, authenticated;
grant execute on function
  private.export_my_notices(), public.my_notices(), public.notices_seen(bigint),
  public.reported_people(), public.decide_reported_person(bigint, boolean)
to authenticated;
