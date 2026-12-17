-- The feed becomes worth reading: a sentence on a post, offered right after the
-- stamp, and posts that only the friends you had at that moment can see.
--
-- It adds two columns, two functions and a daily clean-up, and replaces friend_feed (one more column),
-- toggle_reaction (same rules as reading) and export_my_data (your sentences). share_post stays for older apps.

alter table public.posts
  -- Your own words, on one line. Empty for a plain ticket.
  add column note text not null default '' check (char_length(note) <= 200 and note !~ '[[:cntrl:]]'),
  -- Chosen by the app for each post: sending it again after a lost answer never posts twice.
  add column client_id uuid;
create unique index posts_author_client on public.posts (author, client_id) where client_id is not null;

-- ---------------------------------------------------------------- who sees a post

-- Yours, or a friend's if you were already friends when it was posted: someone added tomorrow doesn't read
-- yesterday. A friendship that ended and started again doesn't bring the old posts back.
create function private.can_see_post(p public.posts) returns boolean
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
    )
  )
$$;

-- ---------------------------------------------------------------- posting

-- What the app needs before it offers to post: how many friends would see it.
create function public.feed_options() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('friends', (
    select count(*) from public.friendships f
    where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)
      and not public.is_blocked(f.requester, f.addressee)
  ))
$$;

-- Shows your friends something you did, with a sentence or without. Returns the post's id.
-- The same `p_client` again returns the first post. The same idea within 6 hours too, as in share_post: it only
-- gains your sentence, if it had none. A sentence can't be changed afterwards, only deleted with its post.
create function public.post_activity(p_client uuid, p_idea_id text, p_title text, p_category text, p_note text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  words text := btrim(coalesce(p_note, ''));
  found_id bigint;
begin
  if me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_client is null then
    raise exception 'a post needs its number' using errcode = '22023';
  end if;
  -- One post at a time per person: two windows can't both pass the checks below.
  perform 1 from public.profiles where id = me for update;
  select id into found_id from public.posts where author = me and client_id = p_client;
  if found_id is not null then
    return found_id;
  end if;
  select id into found_id from public.posts
  where author = me and kind = 'pick' and idea_id = p_idea_id and created_at > now() - interval '6 hours' and expires_at > now()
  order by id desc limit 1;
  if found_id is not null then
    update public.posts set note = words, client_id = p_client where id = found_id and note = '' and words <> '';
    return found_id;
  end if;
  if (select count(*) from public.posts where author = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'you shared a lot today: try again tomorrow' using errcode = '54000';
  end if;
  insert into public.posts (author, kind, idea_id, title, category, note, client_id)
  values (me, 'pick', nullif(p_idea_id, ''), btrim(p_title), coalesce(p_category, ''), words, p_client)
  returning id into found_id;
  return found_id;
end
$$;

-- ---------------------------------------------------------------- reading

-- Same as before, plus `note`, and only the posts from after you became friends.
drop function public.friend_feed(integer);
create function public.friend_feed(p_days integer default 7)
returns table (id bigint, author uuid, display_name text, avatar_icon smallint, avatar_color smallint, kind text, idea_id text,
               title text, category text, detail text, created_at timestamptz, own boolean, mine text[], counts jsonb, note text)
language sql stable security definer set search_path = ''
as $$
  with authors as (
    select auth.uid() as id where auth.uid() is not null
    union
    select case when f.requester = auth.uid() then f.addressee else f.requester end
    from public.friendships f
    where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)
  )
  select p.id, p.author, pr.display_name, pr.avatar_icon, pr.avatar_color, p.kind, p.idea_id, p.title, p.category, p.detail,
         p.created_at, p.author = auth.uid(),
         coalesce((select array_agg(r.emoji order by r.emoji) from public.reactions r where r.post_id = p.id and r.user_id = auth.uid()), '{}'),
         case when p.author = auth.uid() then coalesce((select jsonb_object_agg(c.emoji, c.n) from
           (select r.emoji, count(*) as n from public.reactions r where r.post_id = p.id group by r.emoji) c), '{}'::jsonb) end,
         p.note
  from public.posts p
  join authors a on a.id = p.author
  join public.profiles pr on pr.id = p.author
  where p.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 7))
    and private.can_see_post(p)
  order by p.created_at desc
  limit 100
$$;

-- Same as before, with the rule above instead of "friends today".
create or replace function public.toggle_reaction(p_post bigint, p_emoji text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  post public.posts;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into post from public.posts where id = p_post;
  if post.id is null or post.author = auth.uid() or not private.can_see_post(post) then
    raise exception 'you can only react to your friends'' posts' using errcode = '42501';
  end if;
  if p_emoji not in ('fire', 'laugh', 'eyes', 'clap') then
    raise exception 'unknown reaction' using errcode = '22023';
  end if;
  delete from public.reactions where post_id = p_post and user_id = auth.uid() and emoji = p_emoji;
  if found then
    return false;
  end if;
  if (select count(*) from public.reactions where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'slow down: too many reactions' using errcode = '54000';
  end if;
  insert into public.reactions (post_id, user_id, emoji) values (p_post, auth.uid(), p_emoji);
  return true;
end
$$;

-- ---------------------------------------------------------------- your data

create function private.export_my_notes() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('sentences_you_posted', coalesce(
    (select jsonb_agg(jsonb_build_object('title', p.title, 'note', p.note, 'created_at', p.created_at) order by p.created_at)
     from public.posts p where p.author = auth.uid() and p.note <> ''), '[]'::jsonb))
$$;

-- Replaced in one step, so it keeps its owner and grants: the definition of 20261122120000_tower_duels.sql,
-- plus the last line.
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
)) || private.export_my_tower_duels()
  || private.export_my_notes();

-- ---------------------------------------------------------------- every day

-- Posts were only deleted when somebody shared something. Where pg_cron exists (not in the tests), a daily job does it.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('delete-expired-posts', '17 4 * * *', 'delete from public.posts where expires_at < now()');
  end if;
end
$$;

-- ---------------------------------------------------------------- grants

revoke all on function
  private.can_see_post(public.posts), private.export_my_notes(),
  public.feed_options(), public.post_activity(uuid, text, text, text, text), public.friend_feed(integer)
from public, anon, authenticated;
grant execute on function
  private.export_my_notes(),
  public.feed_options(), public.post_activity(uuid, text, text, text, text), public.friend_feed(integer)
to authenticated;
