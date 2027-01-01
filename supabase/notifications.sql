-- Hourglass notifications
-- Run setup.sql first and deploy the "notify" function, then paste this whole file
-- into Supabase > SQL Editor and press Run. Safe to run more than once.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------
-- 1. Tables
-- "private" is a schema the app and the internet can't reach at all.
-- ---------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- One row per phone or computer that said yes to notifications.
create table if not exists public.push_devices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and char_length(endpoint) < 2000),
  p256dh     text not null check (char_length(p256dh) < 200),
  auth       text not null check (char_length(auth) < 100),
  label      text not null default '' check (char_length(label) < 60),
  created_at timestamptz not null default now()
);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
grant select, insert, update, delete on public.push_devices to authenticated;
drop policy if exists "only my rows" on public.push_devices;
create policy "only my rows" on public.push_devices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- The keys that prove a notification really came from this app. The function makes them
-- by itself the first time it runs, so nobody ever has to copy a private key around.
create table if not exists private.push_config (
  one         boolean primary key default true check (one),
  secret      text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  public_key  text,
  private_key jsonb
);
insert into private.push_config (one) values (true) on conflict do nothing;

-- Notifications waiting to go out, and a memory of what was already sent.
create table if not exists private.push_queue (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null,
  body       text not null,
  tag        text not null,
  url        text not null default '/',
  created_at timestamptz not null default now()
);
create table if not exists private.push_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind    text not null,
  day     date not null,
  primary key (user_id, kind, day)
);

-- ---------------------------------------------------------------
-- 2. Handing notifications to the "notify" function
-- ---------------------------------------------------------------
create or replace function private.push_call(body jsonb) returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://cusozgedrqfzurhlqwqs.supabase.co/functions/v1/notify',
    body := $1,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'apikey', 'sb_publishable_zYsiZxIGrcdNTjWXcKjUFg_Fzy7ajJ2', 'x-push-secret', c.secret),
    timeout_milliseconds := 30000)
  from private.push_config c;
$$;
create or replace function private.push_send() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.push_queue where created_at < now() - interval '10 minutes';
  if exists (select 1 from private.push_queue) or exists (select 1 from private.push_config where public_key is null) then
    perform private.push_call('{}');
  end if;
end $$;

-- The function calls this one to pick up its work. Wrong secret, no work.
create or replace function public.push_take(secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c private.push_config; items jsonb;
begin
  select * into c from private.push_config;
  if secret is distinct from c.secret then raise exception 'wrong secret' using errcode = '28000'; end if;
  if c.public_key is null then return jsonb_build_object('need_keys', true, 'items', '[]'::jsonb); end if;
  perform private.push_tick(clock_timestamp(), false); -- anything due this very second goes out too
  with took as (delete from private.push_queue where id > 0 returning *) -- Supabase refuses a delete with no "where"
  select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'body', t.body, 'tag', t.tag, 'url', t.url,
      'id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth)), '[]'::jsonb)
    into items from took t join public.push_devices d on d.user_id = t.user_id;
  return jsonb_build_object('public_key', c.public_key, 'private_key', c.private_key, 'items', items);
end $$;

create or replace function public.push_save_keys(secret text, public_key text, private_key jsonb) returns void
language sql security definer set search_path = '' as $$
  update private.push_config c set public_key = $2, private_key = $3 where c.secret = $1 and c.public_key is null;
$$;

-- Forgets devices that uninstalled the app or turned notifications off.
create or replace function public.push_gone(secret text, ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices d where d.id = any ($2) and exists (select 1 from private.push_config c where c.secret = $1);
$$;

revoke all on function public.push_take(text), public.push_save_keys(text, text, jsonb), public.push_gone(text, uuid[]) from public, anon, authenticated;
grant execute on function public.push_take(text), public.push_save_keys(text, text, jsonb), public.push_gone(text, uuid[]) to service_role;

-- The app calls these two. The first only gives out the public key.
create or replace function public.push_key() returns text
language sql stable security definer set search_path = '' as $$ select public_key from private.push_config $$;

create or replace function public.push_test() returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from public.push_devices where user_id = me) then return false; end if;
  insert into private.push_log values (me, 'test:' || floor(extract(epoch from now()) / 5), current_date) on conflict do nothing;
  if not found then return false; end if; -- at most one every 5 seconds
  insert into private.push_queue (user_id, title, body, tag) values (me, 'It works', 'Hourglass can reach this device.', 'test');
  perform private.push_send();
  return true;
end $$;
revoke all on function public.push_key(), public.push_test() from public, anon;
grant execute on function public.push_key(), public.push_test() to authenticated;

-- ---------------------------------------------------------------
-- 3. Deciding what to send
-- ---------------------------------------------------------------
create or replace function private.len(minutes numeric) returns text
language sql immutable set search_path = '' as $$
  select case when m >= 60 then (m / 60) || 'h' || case when m % 60 > 0 then ' ' || (m % 60) || 'm' else '' end else m || 'm' end
  from (select greatest(1, round(minutes))::int as m) x
$$;

-- Remembers something was sent. Says no if it already was, so nothing repeats.
create or replace function private.once(who uuid, what text, on_day date) returns boolean
language plpgsql set search_path = '' as $$
begin
  insert into private.push_log values (who, what, on_day) on conflict do nothing;
  return found;
end $$;

-- The day a session belongs to: by the clock where it happened, or your current time zone if
-- it's from before sessions remembered that.
create or replace function private.day_of(at timestamptz, utc_offset int, zone text) returns date
language sql stable set search_path = '' as $$
  select case when $2 is null then (at at time zone zone)::date else ((at at time zone 'UTC') + $2 * interval '1 minute')::date end
$$;

-- Was there a session on this day? "also" is the day of a finished timer that isn't saved yet.
drop function if exists private.did(uuid, date, text);
create or replace function private.did(who uuid, d date, zone text, also date) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(d = also, false) or exists (select 1 from public.sessions s where s.user_id = who and s.seconds > 0
    and s.started_at >= (d - 2)::timestamp at time zone 'UTC' and s.started_at < (d + 3)::timestamp at time zone 'UTC' -- a quick first cut
    and private.day_of(s.started_at, s.utc_offset, zone) = d)
$$;

-- Runs every 15 seconds. For each person: is their timer done, and is a reminder due?
drop function if exists private.push_tick(timestamptz);
create or replace function private.push_tick(at timestamptz default now(), send boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record; n jsonb; tm jsonb; zone text; this_day date; mins numeric; at_ms numeric := extract(epoch from at) * 1000;
  stop numeric; key text; what text; running boolean;
  k text; r jsonb; t numeric; near text[]; due text[]; 
  run_days int; shorts text[]; first_short text; short_count int; lines text[]; ttl text; msg text; busy boolean;
  extra_day date; extra_journey text; extra_seconds numeric;
begin
  for p in select s.user_id, s.data -> 'notify' as n from public.settings s
           where s.data ? 'notify' and exists (select 1 from public.push_devices d where d.user_id = s.user_id)
  loop
    begin -- a problem with one person never stops the rest
      n := p.n; zone := coalesce(n ->> 'tz', 'UTC');
      this_day := (at at time zone zone)::date;
      mins := extract(epoch from (at at time zone zone)::time) / 60;

      -- ---- the timer
      select x.data into tm from public.timer x where x.id = p.user_id;
      running := false; stop := null; extra_day := null; extra_journey := null; extra_seconds := 0;
      if tm is not null and jsonb_typeof(tm) = 'object' then
        stop := case when tm ->> 'phase' = 'done' then (tm ->> 'stop')::numeric
                     when tm ->> 'phase' = 'run' and (tm ->> 'plan')::numeric > 0
                       then (tm ->> 'since')::numeric + ((tm ->> 'plan')::numeric - (tm ->> 'acc')::numeric) * 1000 end;
        key := case when tm ->> 'kind' = 'focus'
                    then 'timer:' || (tm ->> 'sid') || ':' || (coalesce((tm ->> 'count')::int, 0) + case when tm ->> 'phase' = 'run' then 1 else 0 end)
                    else 'break:' || (tm ->> 'start') end;
        -- This only runs every 15 seconds. If a timer ends before the next run, the function gets
        -- called now and told to wait for the exact moment, so the alert is on time.
        if send and (n ->> 'timer')::boolean and tm ->> 'phase' = 'run' and stop > at_ms and stop - at_ms <= 16000
           and private.once(p.user_id, key || ':' || stop::bigint || ':soon', date '2000-01-01') then
          perform private.push_call(jsonb_build_object('until', stop::bigint));
        end if;
        running := tm ->> 'phase' = 'run' and tm ->> 'kind' = 'focus' and (stop is null or stop > at_ms);
        if (n ->> 'timer')::boolean and stop <= at_ms
           and at_ms - stop < (case when tm ->> 'phase' = 'done' then 120000 else 600000 end) then
          if private.once(p.user_id, key, date '2000-01-01') then
            select j.name into what from public.journeys j where j.user_id = p.user_id and j.id::text = tm ->> 'journey_id';
            insert into private.push_queue (user_id, title, body, tag, url) values (p.user_id,
              case when tm ->> 'kind' = 'focus' then 'Time''s up' else 'Break''s over' end,
              case when tm ->> 'kind' = 'focus' then coalesce(what, 'Your session') || ' is logged. Still working?' else 'Ready for the next one?' end,
              'timer', '/timer');
          end if;
        end if;
      end if;
      if running then
        -- Never interrupt someone who is already focusing. Remember what came due, so it can
        -- still go out after. Not "time to study", since that's what they're doing.
        foreach k in array array['streak', 'goal'] loop
          r := n -> k;
          if r is null or not coalesce((r ->> 'on')::boolean, false) then continue; end if;
          if k <> 'streak' and not coalesce(r -> 'days' @> to_jsonb(extract(dow from this_day)::int), false) then continue; end if;
          t := extract(epoch from (r ->> 'time')::time) / 60;
          if t <= mins and t > mins - 30 then perform private.once(p.user_id, 'held:' || k, this_day); end if;
        end loop;
        continue;
      end if;
      -- A timer that ran out with every device asleep gets saved when the app opens next.
      -- The time is already earned, so count it now.
      if tm ->> 'kind' = 'focus' and tm ->> 'phase' = 'run' and stop <= at_ms then
        extra_day := private.day_of(to_timestamp((tm ->> 'start')::numeric / 1000), (tm ->> 'off')::int, zone);
        extra_journey := tm ->> 'journey_id';
        extra_seconds := (tm ->> 'plan')::numeric - coalesce((select s.seconds from public.sessions s where s.user_id = p.user_id and s.id::text = tm ->> 'sid'), 0);
      end if;

      -- ---- reminders. "due" are the ones whose time just came. "near" also has the ones
      -- coming up in the next 3 hours, so they can be grouped into one.
      near := '{}'; due := '{}';
      foreach k in array array['streak', 'goal', 'study'] loop
        r := n -> k;
        if r is null or not coalesce((r ->> 'on')::boolean, false) then continue; end if;
        if k <> 'streak' and not coalesce(r -> 'days' @> to_jsonb(extract(dow from this_day)::int), false) then continue; end if;
        t := extract(epoch from (r ->> 'time')::time) / 60;
        if t > mins + 180 or (t <= mins - 30 and not exists (select 1 from private.push_log l
          where l.user_id = p.user_id and l.kind = 'held:' || k and l.day = this_day)) then continue; end if;
        if exists (select 1 from private.push_log l where l.user_id = p.user_id and l.kind = k and l.day = this_day) then continue; end if;
        near := near || k;
        if t <= mins then due := due || k; end if;
      end loop;
      if cardinality(due) = 0 then continue; end if;

      -- ---- are they actually true right now?
      if 'streak' = any (near) then
        -- Walk back one day at a time and stop at the first empty one, instead of reading everything.
        run_days := 0;
        if not private.did(p.user_id, this_day, zone, extra_day) then
          while private.did(p.user_id, this_day - 1 - run_days, zone, extra_day) loop run_days := run_days + 1; end loop;
        end if;
        if run_days < 2 then
          near := array_remove(near, 'streak'); due := array_remove(due, 'streak');
        end if;
      end if;
      shorts := '{}'; short_count := 0; first_short := null;
      select coalesce(array_agg(private.len(z.short) || ' left on ' || z.name order by z.short) filter (where z.rn <= 3), '{}'), count(*),
             min(private.len(z.short) || '|' || z.name) filter (where z.rn = 1)
        into shorts, short_count, first_short
        from (select y.*, row_number() over (order by y.short, y.name) as rn from (
          select j.name, j.weekly_minutes - (coalesce(sum(s.seconds), 0)
            + case when j.id::text = extra_journey and extra_day >= date_trunc('week', this_day::timestamp)::date then extra_seconds else 0 end) / 60.0 as short
          from public.journeys j left join public.sessions s on s.journey_id = j.id
            and s.started_at >= (date_trunc('week', this_day::timestamp) - interval '2 days') at time zone 'UTC'
            and private.day_of(s.started_at, s.utc_offset, zone) between date_trunc('week', this_day::timestamp)::date and this_day
          where j.user_id = p.user_id and j.weekly_minutes > 0 group by j.id) y where y.short >= 1) z;
      if 'goal' = any (near) and short_count = 0 then near := array_remove(near, 'goal'); due := array_remove(due, 'goal'); end if;
      if cardinality(due) = 0 then continue; end if;

      busy := coalesce((n ->> 'group')::boolean, true) and cardinality(near) >= 2;
      if busy then
        -- ---- one notification for everything
        lines := '{}';
        if 'streak' = any (near) then lines := lines || ('Your ' || run_days || ' day streak ends tonight'); end if;
        if 'goal' = any (near) then
          lines := lines || shorts;
          if short_count > 3 then lines := lines || ('and ' || (short_count - 3) || ' more'); end if;
        end if;
        if 'study' = any (near) then lines := lines || 'You planned to study today'::text; end if;
        ttl := case when cardinality(lines) >= 3 then 'You''ve got a lot going on today' else 'Two things need you today' end;
        insert into private.push_queue (user_id, title, body, tag) values (p.user_id, ttl, array_to_string(lines, e'\n') || e'\nStart with one session.', 'reminder');
      end if;

      foreach k in array near loop
        t := extract(epoch from (n -> k ->> 'time')::time) / 60;
        -- Grouping covers anything due within the hour, plus the weekly goal. A reminder set
        -- for much later still comes at its own time, like a last call for your streak.
        if k = any (due) or (busy and (t <= mins + 60 or k = 'goal')) then
          if not private.once(p.user_id, k, this_day) or busy then continue; end if;
          if k = 'streak' then ttl := 'Your ' || run_days || ' day streak ends tonight'; msg := 'One session keeps it going.';
          elsif k = 'goal' and short_count = 1 then
            ttl := 'You''re ' || split_part(first_short, '|', 1) || ' short on ' || substr(first_short, strpos(first_short, '|') + 1) || ' this week';
            msg := case when extract(isodow from this_day) = 7 then 'Today is the last day to hit it.' else 'You have until Sunday.' end;
          elsif k = 'goal' then
            ttl := 'You''re short on ' || short_count || ' goals this week';
            msg := array_to_string(shorts, e'\n') || case when short_count > 3 then e'\nand ' || (short_count - 3) || ' more' else '' end;
          else
            ttl := 'Time to study';
            msg := case when short_count > 0 then shorts[1] || ' this week.' else 'Pick a journey and start a session.' end;
          end if;
          insert into private.push_queue (user_id, title, body, tag) values (p.user_id, ttl, msg, 'reminder-' || k);
        end if;
      end loop;
    exception when others then
      raise warning 'hourglass reminder problem: %', sqlerrm; -- shows up in Supabase > Logs
    end;
  end loop;
  if send then perform private.push_send(); end if;
end $$;
revoke all on all functions in schema private from public;

-- ---------------------------------------------------------------
-- 4. The schedule
-- ---------------------------------------------------------------
select cron.schedule('hourglass-notifications', '15 seconds', 'select private.push_tick()');
select cron.schedule('hourglass-cleanup', '17 9 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '1 day';
  delete from private.push_log where day < current_date - 15 and kind not like 'timer:%' and kind not like 'break:%';
  delete from private.push_log where kind like 'timer:%' or kind like 'break:%' or kind like 'test:%';
$$);

select 'Notifications are set up' as result;
