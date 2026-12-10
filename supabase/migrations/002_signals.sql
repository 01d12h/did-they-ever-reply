-- Same-job signals: buttons only (heard back / rejected / still nothing), one feed per posting
create table if not exists public.signals (
  id uuid primary key default gen_random_uuid(),
  posting_key text not null check (char_length(posting_key) between 1 and 300),
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('heard_back','rejected','still_nothing')),
  day int not null default 0 check (day between 0 and 365),
  created_at timestamptz not null default now()
);

create index if not exists signals_posting_key_idx on public.signals (posting_key, created_at desc);

alter table public.signals enable row level security;

drop policy if exists "read all" on public.signals;
create policy "read all" on public.signals for select to authenticated, anon using (true);

drop policy if exists "insert own" on public.signals;
create policy "insert own" on public.signals for insert to authenticated with check (user_id = auth.uid());

alter publication supabase_realtime add table public.signals;
