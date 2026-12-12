-- Keep-alive heartbeat.
--
-- A free Supabase project pauses after a week without enough database
-- activity. The daily Vercel cron (GET /api/keep-alive) calls
-- public.keep_alive(), which writes one row here. A write is unambiguous
-- database activity, and the stored time shows when the cron last ran.
--
-- The table holds no user data: one row, one timestamp. RLS is on with no
-- policies, so nobody can read or change it directly; the two functions below
-- are the only way in.

create table public.keep_alive (
  id smallint primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now()
);

alter table public.keep_alive enable row level security;

-- Records a ping and returns its time.
create or replace function public.keep_alive()
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  insert into public.keep_alive (id, pinged_at)
  values (1, now())
  on conflict (id) do update set pinged_at = excluded.pinged_at
  returning pinged_at;
$$;

-- Returns when the last ping happened, without recording a new one.
create or replace function public.last_keep_alive()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select pinged_at from public.keep_alive where id = 1;
$$;

revoke all on function public.keep_alive() from public;
revoke all on function public.last_keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
grant execute on function public.last_keep_alive() to anon, authenticated;
