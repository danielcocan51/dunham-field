-- Dunham Field: AI nameplate reader. NOT APPLIED. Run only on Daniel's yes.
-- plate_log: one row per call to the AI service, so the monthly cap can be checked and the office can see the cost.
-- plate_specs: the maker's spec found for one model, so each model is looked up on the web once.
-- No photos and no plate text from a customer's unit are kept here.
create table if not exists public.plate_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  month text not null,            -- 2026-12, Los Angeles time
  pid text,                       -- people.id of the tech
  kind text not null default 'read', -- read, specs or compare
  model text not null,
  cost numeric(10,6) not null default 0,
  ok boolean not null default false,
  why text
);
create index if not exists plate_log_month on public.plate_log (month);
create index if not exists plate_log_pid_time on public.plate_log (pid, created_at);
create table if not exists public.plate_specs (
  key text primary key,           -- make|model, letters and digits only
  make text,
  model text,
  specs jsonb not null default '[]'::jsonb,
  model_used text,
  created_at timestamptz not null default now()
);
alter table public.plate_log enable row level security;
alter table public.plate_specs enable row level security;
-- Accounting admins may read both. Nobody writes from the app; only the edge function (service role) does.
drop policy if exists plate_log_read on public.plate_log;
create policy plate_log_read on public.plate_log for select to authenticated using (public.my_acct_admin());
drop policy if exists plate_specs_read on public.plate_specs;
create policy plate_specs_read on public.plate_specs for select to authenticated using (public.my_acct_admin());
-- Undo: drop table if exists public.plate_specs; drop table if exists public.plate_log;
