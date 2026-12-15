-- Dunham Field: AI nameplate reader log. NOT APPLIED. Run only on Daniel's yes.
-- One row per call to the AI service, so the monthly cap can be checked and the office can see the cost.
-- No photos and no plate text are kept here.
create table if not exists public.plate_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  month text not null,            -- 2026-12, Los Angeles time
  pid text,                       -- people.id of the tech
  model text not null,
  cost numeric(10,6) not null default 0,
  ok boolean not null default false,
  why text
);
create index if not exists plate_log_month on public.plate_log (month);
create index if not exists plate_log_pid_time on public.plate_log (pid, created_at);
alter table public.plate_log enable row level security;
-- Accounting admins may read it. Nobody writes from the app; only the edge function (service role) does.
drop policy if exists plate_log_read on public.plate_log;
create policy plate_log_read on public.plate_log for select to authenticated using (public.my_acct_admin());
-- Undo: drop table if exists public.plate_log;
