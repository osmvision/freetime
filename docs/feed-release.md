# Putting the new feed live

The server side of phase 1 of the feed: a sentence on what you did, offered right after the stamp. One
migration, no Edge Function. Nothing here has been applied to the live project.

## What it adds

**Migration** `supabase/migrations/20261217120000_feed_notes.sql`

| Change | What for |
| ------ | -------- |
| `posts.note`, `posts.client_id` | The sentence (200 characters, one line), and the number that stops a post from being sent twice |
| `feed_options` (new) | How many friends would see a post. The app only offers to post if there is at least one |
| `post_activity` (new) | Posts, with a sentence or without. At most 20 a day, and one per idea in 6 hours |
| `friend_feed` (replaced) | Gives the sentence too |
| `toggle_reaction` (replaced) | You can react to what you can read, and nothing else |
| `export_my_data` (replaced) | Gains `sentences_you_posted` |
| `delete-expired-posts` (daily job, 04:17 UTC) | Deletes posts older than 7 days. Turns on `pg_cron` if it is off |

One rule gets stricter, for everyone: a friend only sees what was posted **after** you became friends.

## Order

1. Apply the migration.
2. Then merge to `main`, which puts the web version online, and publish the app.

Released apps keep working: `share_post` stays, and they ignore the extra column of `friend_feed`. An app that meets
a server without the migration does not offer to write a sentence, and works as before.

## Apply it

```bash
supabase db push --dry-run   # names this migration and no other
supabase db push
```

Run it at a quiet moment: `friend_feed` is dropped and created again, in the same transaction.

## Check it

With two test accounts that are friends, A and B:

1. A stamps a ticket, writes a sentence and posts. B sees it in Friends, Feed.
2. B reacts. A sees the reaction. A deletes the post and it disappears for B.
3. "Export my data" for A still works and lists the sentence, before A deletes the post.
4. The daily job exists: `select jobname, schedule, active from cron.job;`
5. This answers no rows (nobody reads the tables directly, and visitors call nothing):

   ```sql
   select routine_name, grantee from information_schema.routine_privileges
   where routine_name in ('feed_options', 'post_activity', 'friend_feed') and grantee in ('PUBLIC', 'anon');
   ```

## Undo it

Run this in the SQL editor. **It deletes the sentences**; the posts stay. The tests run this very script and check that
the functions, rights and columns are back as they were. `pg_cron` itself stays on.

```sql
-- undo 20261217120000_feed_notes.sql
begin;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'delete-expired-posts';
  end if;
end
$$;

create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = ''
return private.export_my_data_before_presence() || jsonb_build_object('game_presence', (
  select coalesce(jsonb_agg(jsonb_build_object('match', p.match_id, 'seen_at', p.seen_at) order by p.seen_at), '[]'::jsonb)
  from public.match_presence p
  where p.user_id = (select auth.uid())
)) || private.export_my_tower_duels();

create or replace function public.toggle_reaction(p_post bigint, p_emoji text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  writer uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select author into writer from public.posts where id = p_post and expires_at > now();
  if writer is null or writer = auth.uid() or not public.can_see_author(writer) then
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

drop function public.friend_feed(integer);
create function public.friend_feed(p_days integer default 7)
returns table (id bigint, author uuid, display_name text, avatar_icon smallint, avatar_color smallint, kind text, idea_id text,
               title text, category text, detail text, created_at timestamptz, own boolean, mine text[], counts jsonb)
language sql stable security definer set search_path = ''
as $$
  with authors as (
    select auth.uid() as id where auth.uid() is not null
    union
    select case when f.requester = auth.uid() then f.addressee else f.requester end
    from public.friendships f
    where f.status = 'accepted' and auth.uid() in (f.requester, f.addressee)
      and not public.is_blocked(f.requester, f.addressee)
  )
  select p.id, p.author, pr.display_name, pr.avatar_icon, pr.avatar_color, p.kind, p.idea_id, p.title, p.category, p.detail,
         p.created_at, p.author = auth.uid(),
         coalesce((select array_agg(r.emoji order by r.emoji) from public.reactions r where r.post_id = p.id and r.user_id = auth.uid()), '{}'),
         case when p.author = auth.uid() then coalesce((select jsonb_object_agg(c.emoji, c.n) from
           (select r.emoji, count(*) as n from public.reactions r where r.post_id = p.id group by r.emoji) c), '{}'::jsonb) end
  from public.posts p
  join authors a on a.id = p.author
  join public.profiles pr on pr.id = p.author
  where p.expires_at > now() and p.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 7))
  order by p.created_at desc
  limit 100
$$;
revoke all on function public.friend_feed(integer) from public, anon, authenticated;
grant execute on function public.friend_feed(integer) to authenticated;

drop function private.export_my_notes();
drop function public.post_activity(uuid, text, text, text, text);
drop function public.feed_options();
drop function private.can_see_post(public.posts);
alter table public.posts drop column note, drop column client_id; -- the index goes too

commit;
```

Then `supabase migration repair --status reverted 20261217120000`.
