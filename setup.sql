-- Hourglass database setup
-- Paste this whole file into Supabase > SQL Editor and press Run.
-- It is safe to run more than once. It never deletes your data.

-- ---------------------------------------------------------------
-- 1. Tables
-- Every row has a user_id. That column is what the privacy rules check.
-- ---------------------------------------------------------------

create table if not exists public.journeys (
  id             uuid primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 60),
  icon           text not null default 'book',
  color          text not null default 'blue',
  weekly_minutes integer not null default 180 check (weekly_minutes between 0 and 10080),
  target_minutes integer check (target_minutes > 0),
  target_date    date,
  position       integer not null default 0,
  created_at     timestamptz not null default now(),
  unique (id, user_id)
);

-- Added later, so a database set up before then gets it too.
alter table public.journeys add column if not exists target_date date;

create table if not exists public.sub_journeys (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  journey_id uuid not null,
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (journey_id, user_id) references public.journeys (id, user_id) on delete cascade
);

create table if not exists public.tasks (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  journey_id uuid,
  title      text not null check (char_length(title) between 1 and 200),
  note       text not null default '',
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (journey_id, user_id) references public.journeys (id, user_id) on delete set null (journey_id)
);

-- seconds is focus time only, so pauses are not counted.
-- utc_offset is how far the clock was from UTC where it happened, in minutes. Empty on older sessions.
create table if not exists public.sessions (
  id             uuid primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  journey_id     uuid not null,
  sub_journey_id uuid,
  task_id        uuid,
  started_at     timestamptz not null,
  ended_at       timestamptz not null,
  seconds        integer not null check (seconds between 0 and 86400),
  note           text not null default '',
  utc_offset     integer check (utc_offset between -900 and 900),
  created_at     timestamptz not null default now(),
  check (ended_at >= started_at),
  foreign key (journey_id, user_id) references public.journeys (id, user_id) on delete cascade,
  foreign key (sub_journey_id, user_id) references public.sub_journeys (id, user_id) on delete set null (sub_journey_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id)
);

alter table public.sessions add column if not exists utc_offset integer check (utc_offset between -900 and 900);

create index if not exists sessions_by_day on public.sessions (user_id, started_at);

-- One row per person: the timer that is going right now, if there is one.
-- This is how a timer started on your phone shows up on your desktop.
create table if not exists public.timer (
  id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  user_id    uuid not null default auth.uid() check (user_id = id),
  data       jsonb,
  updated_at timestamptz not null default now()
);

-- One row per person: timer lengths and other choices.
create table if not exists public.settings (
  id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  user_id    uuid not null default auth.uid() check (user_id = id),
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- Every row remembers when it last changed. The app uses this to ask for
-- "only what's new" instead of downloading everything each time.
create or replace function public.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['journeys', 'sub_journeys', 'tasks', 'sessions', 'timer', 'settings'] loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function public.touch()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- 2. Privacy
-- RLS is turned on for every table, then one rule is added to each:
-- you can only touch rows where user_id is you.
-- Logged out visitors ("anon") get no access at all.
-- ---------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['journeys', 'sub_journeys', 'tasks', 'sessions', 'timer', 'settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists "only my rows" on public.%I', t);
    execute format(
      'create policy "only my rows" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- One request that returns every row changed since a given time, for all tables.
-- "security invoker" means it follows the privacy rules above like any other request.
create or replace function public.changes(since timestamptz default null) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare t text; part jsonb; result jsonb := jsonb_build_object('now', now());
begin
  foreach t in array array['journeys', 'sub_journeys', 'tasks', 'sessions', 'timer', 'settings'] loop
    execute format(
      'select jsonb_build_object(''count'', count(*), ''rows'',
         coalesce(jsonb_agg(to_jsonb(x)) filter (where $1 is null or x.updated_at > $1), ''[]''::jsonb))
       from public.%I x', t) into part using since;
    result := result || jsonb_build_object(t, part);
  end loop;
  return result;
end $$;
revoke all on function public.changes(timestamptz) from public, anon;
grant execute on function public.changes(timestamptz) to authenticated;

-- ---------------------------------------------------------------
-- 3. Live updates
-- Lets one device hear about changes made on another one.
-- ---------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['journeys', 'sub_journeys', 'tasks', 'sessions', 'timer', 'settings'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select 'Hourglass is set up' as result;
