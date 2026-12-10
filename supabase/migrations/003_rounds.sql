-- Room round: everyone in the room applies to one fake job, the host advances stages live.
-- Host = a row in public.hosts (filled by hand in SQL). No email or secret in client code.

create table if not exists public.hosts (
  user_id uuid primary key
);
alter table public.hosts enable row level security;
drop policy if exists "read own" on public.hosts;
create policy "read own" on public.hosts for select to authenticated using (user_id = auth.uid());

create or replace function public.is_host() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hosts where user_id = auth.uid());
$$;
grant execute on function public.is_host() to authenticated;

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  job_title text not null,
  company text not null default 'Builder Day Inc.',
  stage int not null default 0 check (stage between 0 and 6),
  day int not null default 0,
  status text not null default 'recruiting' check (status in ('recruiting','running','done')),
  next_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds(id) on delete cascade,
  user_id uuid default auth.uid(),          -- null for bots
  nickname text not null check (char_length(nickname) between 1 and 24),
  stage_reached int not null default 0,
  outcome text not null default 'active' check (outcome in ('active','rejected','ghosted','offer','moved_on')),
  is_bot boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (round_id, user_id)
);
create index if not exists applications_round_idx on public.applications (round_id);

alter table public.rounds enable row level security;
alter table public.applications enable row level security;

drop policy if exists "read all" on public.rounds;
create policy "read all" on public.rounds for select to authenticated, anon using (true);

drop policy if exists "read all" on public.applications;
create policy "read all" on public.applications for select to authenticated, anon using (true);

-- Join only while the round is recruiting, only as yourself, only as a fresh human row.
drop policy if exists "join own" on public.applications;
create policy "join own" on public.applications for insert to authenticated
  with check (
    user_id = auth.uid() and is_bot = false and outcome = 'active' and stage_reached = 0
    and exists (select 1 from public.rounds r where r.id = round_id and r.status = 'recruiting')
  );

-- Host: open a new round (closes any open one). p_bots fills the room with fake applicants.
create or replace function public.new_round(p_title text, p_company text default 'Builder Day Inc.', p_bots int default 0, p_next_in int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_names text[] := array['mina','jay','priya','omar','lucas','hana','theo','aisha','ben','yuki','sam','ola',
                          'diego','nora','kai','ruth','ivan','leila','max','zoe','arjun','chloe','eli'];
begin
  if not public.is_host() then raise exception 'host only'; end if;
  update public.rounds set status = 'done' where status <> 'done';
  insert into public.rounds (job_title, company, next_at)
    values (p_title, coalesce(p_company, 'Builder Day Inc.'),
            case when p_next_in is null then null else now() + make_interval(secs => p_next_in) end)
    returning id into v_id;
  insert into public.applications (round_id, user_id, nickname, is_bot)
    select v_id, null, n || '·bot', true
    from unnest(v_names[1:least(greatest(coalesce(p_bots,0),0), 23)]) as n;
  return v_id;
end $$;

-- Host: move the round one stage forward. Returns nicknames who passed (offer winner at stage 5).
create or replace function public.advance_stage(p_round uuid, p_next_in int default null)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  v_round public.rounds;
  v_t int;
  v_n int;
  v_k int;
  v_days int[] := array[0,9,16,23,30,35,45];
  v_rate numeric;
  v_names text[];
begin
  if not public.is_host() then raise exception 'host only'; end if;
  select * into v_round from public.rounds where id = p_round for update;
  if not found then raise exception 'round not found'; end if;
  if v_round.status = 'done' then raise exception 'round already closed'; end if;
  v_t := v_round.stage + 1;

  if v_t between 1 and 4 then
    select count(*) into v_n from public.applications where round_id = p_round and outcome = 'active';
    v_rate := case v_t when 1 then 0.4 else 0.5 end;
    v_k := greatest(1, round(v_n * v_rate)::int);
    if v_t = 4 then v_k := greatest(v_k, 2); end if;
    v_k := least(v_k, v_n);
    with picked as (
      select id from public.applications
      where round_id = p_round and outcome = 'active'
      order by random() limit v_k
    ), up as (
      update public.applications a set stage_reached = v_t, updated_at = now()
      from picked where a.id = picked.id
      returning a.nickname
    )
    select coalesce(array_agg(nickname), '{}') into v_names from up;
    update public.applications
      set outcome = case when random() < 0.5 then 'rejected' else 'ghosted' end, updated_at = now()
      where round_id = p_round and outcome = 'active' and stage_reached < v_t;
  elsif v_t = 5 then
    with picked as (
      select id from public.applications
      where round_id = p_round and outcome = 'active'
      order by random() limit 1
    ), up as (
      update public.applications a set stage_reached = 5, outcome = 'offer', updated_at = now()
      from picked where a.id = picked.id
      returning a.nickname
    )
    select coalesce(array_agg(nickname), '{}') into v_names from up;
    update public.applications set outcome = 'rejected', updated_at = now()
      where round_id = p_round and outcome = 'active';
  else
    v_names := '{}';
  end if;

  update public.rounds set
    stage = v_t,
    day = v_days[v_t + 1],
    status = case when v_t >= 6 then 'done' else 'running' end,
    next_at = case when p_next_in is null or v_t >= 6 then null else now() + make_interval(secs => p_next_in) end
  where id = p_round;

  return v_names;
end $$;

-- Applicant: leave a closed round on your own terms.
create or replace function public.move_on(p_round uuid) returns void
language sql security definer set search_path = public as $$
  update public.applications set outcome = 'moved_on', updated_at = now()
  where round_id = p_round and user_id = auth.uid() and outcome in ('ghosted','rejected');
$$;

revoke execute on function public.new_round(text, text, int, int) from public, anon;
revoke execute on function public.advance_stage(uuid, int) from public, anon;
revoke execute on function public.move_on(uuid) from public, anon;
grant execute on function public.new_round(text, text, int, int) to authenticated;
grant execute on function public.advance_stage(uuid, int) to authenticated;
grant execute on function public.move_on(uuid) to authenticated;

alter table public.rounds replica identity full;
alter table public.applications replica identity full;
alter publication supabase_realtime add table public.rounds;
alter publication supabase_realtime add table public.applications;

-- After running: add Mirae's host user id (shown on /screen as "host id: …"):
-- insert into public.hosts (user_id) values ('<uuid>');
