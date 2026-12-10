-- Solo runs: one row per finished simulation (without or with the app)
create table if not exists public.solo_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  nickname text not null check (char_length(nickname) between 1 and 24),
  job_title text not null,
  company text not null,
  stage_reached int not null check (stage_reached between 0 and 6),
  outcome text not null check (outcome in ('offer','rejected','ghosted','moved_on')),
  first_reply_day int,       -- first day the company said anything; null = never
  reply_day int,              -- last day the company said anything; null = never replied
  followed_up boolean not null default false,
  with_app boolean not null default false,
  end_day int not null default 45,
  created_at timestamptz not null default now()
);

alter table public.solo_runs enable row level security;

drop policy if exists "read all" on public.solo_runs;
create policy "read all" on public.solo_runs for select to authenticated, anon using (true);

drop policy if exists "insert own" on public.solo_runs;
create policy "insert own" on public.solo_runs for insert to authenticated with check (user_id = auth.uid());

alter publication supabase_realtime add table public.solo_runs;

-- Crowd stats the coach reads (without-app runs only, so the coach doesn't count itself)
create or replace view public.company_reply_stats with (security_invoker = true) as
select
  company,
  count(*)::int as runs,
  percentile_cont(0.5) within group (order by first_reply_day)
    filter (where first_reply_day is not null) as median_first_reply_day,
  count(*) filter (where outcome = 'ghosted')::int as ghosted,
  round(100.0 * count(*) filter (where outcome = 'ghosted') / nullif(count(*), 0))::int as ghosted_pct
from public.solo_runs
where with_app = false
group by company;

grant select on public.company_reply_stats to anon, authenticated;
