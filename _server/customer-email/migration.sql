-- Dunham Field customer emails: database part. NOT APPLIED. Needs Daniel's yes.
-- Safe to run more than once. It sends nothing by itself: the trigger only adds a row to email_log
-- when the company switch, the "Work finished" switch and that customer's switch are all on.

create table if not exists public.email_log (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('done','visit','invoice','reminder','quote','test')),
  ref text not null,
  loc text,
  to_addr text,
  subject text,
  body text,
  status text not null default 'queued',
  why text,
  tries int not null default 0,
  by_pid text,
  req text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (kind, ref)
);
alter table public.email_log enable row level security;
-- One record per tap of Email invoice, Remind or Email quote, and when a send started (to catch ones that stopped halfway).
alter table public.email_log add column if not exists req text;
alter table public.email_log add column if not exists claimed_at timestamptz;
create unique index if not exists email_log_req on public.email_log (kind, req) where req is not null;
alter table public.email_log drop constraint if exists email_log_status_check;
alter table public.email_log add constraint email_log_status_check
  check (status in ('queued','sending','sent','skipped','failed'));
revoke all on public.email_log from public, anon, authenticated;
grant select (id,kind,ref,loc,to_addr,subject,status,why,created_at,sent_at)
  on public.email_log to authenticated;
grant select, insert, update on public.email_log to service_role;
-- Owners and accounting admins can read the log in the app. Nobody writes from the app: only the server function does.
drop policy if exists email_log_read on public.email_log;
create policy email_log_read on public.email_log for select to authenticated using (
  public.my_role() in ('super','admin') or
  (public.my_role() = 'office' and public.my_acct_admin())
);

-- A job is closed: line up one "Work finished" email for it (a crew shares one email).
create or replace function public.email_on_done() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cfg jsonb; lid text; r text;
begin
  begin
    if coalesce(new.data->>'status','') <> 'done' then return new; end if;
    if tg_op = 'UPDATE' and coalesce(old.data->>'status','') = 'done' then return new; end if;
    lid := nullif(new.data->>'loc','');
    if lid is null or nullif(new.data->>'splitFrom','') is not null or coalesce(new.data->>'walk','') in ('true','1') then return new; end if;
    select data into cfg from public.settings where id = 'emails';
    if cfg is null or cfg->'on' is distinct from 'true'::jsonb
       or cfg->'k'->'done' is distinct from 'true'::jsonb
       or cfg->'locs'->lid is distinct from 'true'::jsonb then return new; end if;
    r := coalesce(nullif(new.data->>'crew',''), new.id);
    insert into public.email_log(kind, ref, loc) values ('done', r, lid) on conflict (kind, ref) do nothing;
  exception when others then
    -- Never stop a job from saving because of an email.
    return new;
  end;
  return new;
end $$;
revoke all on function public.email_on_done() from public, anon, authenticated;

drop trigger if exists work_email_done on public.work;
create trigger work_email_done after insert or update on public.work
  for each row execute function public.email_on_done();
