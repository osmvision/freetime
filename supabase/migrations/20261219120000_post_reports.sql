-- Reporting a post of the feed. The person who reports it stops seeing it at once. For a serious reason nobody but its
-- author sees it until an admin has looked. Admins see the reported posts, never the feed.

create table public.post_reports (
  id bigint generated always as identity primary key,
  -- Emptied, not deleted, when the post or an account goes: deleting a post must not erase the report.
  post_id bigint references public.posts (id) on delete set null,
  reporter uuid references public.profiles (id) on delete set null,
  author uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other')),
  details text not null default '' check (char_length(details) <= 500 and details !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]'),
  title text not null,
  note text not null,
  status text not null default 'open' check (status in ('open', 'kept', 'removed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index post_reports_once on public.post_reports (post_id, reporter);
create index post_reports_open on public.post_reports (created_at) where status = 'open';
create index post_reports_reporter on public.post_reports (reporter, created_at);
create index post_reports_author on public.post_reports (author);
alter table public.post_reports enable row level security;
revoke all on public.post_reports from public, anon, authenticated;

-- A post an admin chose to keep is never hidden from everyone again.
create function private.post_is_hidden(p_post bigint) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.post_reports r where r.post_id = p_post and r.reporter = auth.uid())
    or (exists (select 1 from public.post_reports r where r.post_id = p_post and r.status = 'open'
                and r.reason in ('hate', 'sexual', 'violence', 'self_harm'))
        and not exists (select 1 from public.post_reports r where r.post_id = p_post and r.status = 'kept'))
$$;

create or replace function private.can_see_post(p public.posts) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and p.expires_at > now() and (
    p.author = auth.uid()
    or (
      not public.is_blocked(auth.uid(), p.author)
      and exists (
        select 1 from public.friendships f
        where f.status = 'accepted' and coalesce(f.accepted_at, f.created_at) <= p.created_at
          and ((f.requester = auth.uid() and f.addressee = p.author) or (f.requester = p.author and f.addressee = auth.uid()))
      )
      and not private.post_is_hidden(p.id)
    )
  )
$$;

create function public.report_post(p_post bigint, p_reason text, p_details text default '') returns void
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
end
$$;

-- What is waiting for an admin, oldest first. Who reported is not shown.
create function public.reported_posts() returns table (
  id bigint, reason text, details text, title text, note text, author_name text, created_at timestamptz, still_there boolean
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select r.id, r.reason, r.details, r.title, r.note, p.display_name, r.created_at, r.post_id is not null
    from public.post_reports r left join public.profiles p on p.id = r.author
    where r.status = 'open' order by r.created_at, r.id limit 100;
end
$$;

-- One decision closes every open report about the same post.
create function public.decide_reported_post(p_report bigint, p_remove boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  the_post bigint;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select post_id into the_post from public.post_reports where id = p_report;
  update public.post_reports set status = case when p_remove then 'removed' else 'kept' end, decided_at = now()
  where status = 'open' and (id = p_report or post_id = the_post);
  if p_remove then
    delete from public.posts where id = the_post;
  end if;
end
$$;

create function private.export_my_post_reports() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('posts_you_reported', coalesce(
    (select jsonb_agg(jsonb_build_object('title', r.title, 'reason', r.reason, 'details', r.details, 'created_at', r.created_at) order by r.created_at)
     from public.post_reports r where r.reporter = auth.uid()), '[]'::jsonb))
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
  || private.export_my_post_reports();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    perform cron.schedule('delete-old-post-reports', '27 4 * * *',
      $job$delete from public.post_reports where decided_at < now() - interval '1 year'$job$);
  end if;
end
$$;

revoke all on function
  private.post_is_hidden(bigint), private.export_my_post_reports(),
  public.report_post(bigint, text, text), public.reported_posts(), public.decide_reported_post(bigint, boolean)
from public, anon, authenticated;
grant execute on function
  private.export_my_post_reports(),
  public.report_post(bigint, text, text), public.reported_posts(), public.decide_reported_post(bigint, boolean)
to authenticated;
