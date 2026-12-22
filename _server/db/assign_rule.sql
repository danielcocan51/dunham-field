-- Who gives out work, and no more foreman role (Dec 22, 2026).
--
-- 1. Only the people who give out work can put a job on someone else or move it to someone else:
--      the owner always, an admin unless perms.assign is false,
--      accounting only with the schedule (perms.sched) and unless perms.assign is false.
--    A tech can still save, finish and split their own jobs, and leave a new one for nobody yet.
--    Giving a job to a teammate goes through work_offer_answer and work_task_offer_answer. Those run as their owner
--    after the other person says yes, so this check lets them through.
--    Finished work copied by the office (splitting an invoice, bringing deleted work back) keeps the tech it had.
-- 2. No person can be saved as a foreman any more. Nobody has that role when this runs, and it stops if someone does.
--    The other rules still name the role. With nobody able to hold it, those words do nothing.
--
-- Safe to run before or after the app update: the app from field-v56 on never asks for what this refuses.
-- Undo: drop trigger work_assign_rule on public.work; drop function field_private.work_assign_rule(); drop function field_private.can_assign();
--       alter table public.people drop constraint people_role_check;
--       alter table public.people add constraint people_role_check check (role = any (array['super','admin','foreman','tech','office','customer','sales']));

create schema if not exists field_private;
grant usage on schema field_private to authenticated;

create or replace function field_private.can_assign()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p.role
      when 'super' then true
      when 'admin' then coalesce((p.perms->>'assign')::boolean, true)
      when 'office' then coalesce((p.perms->>'sched')::boolean, false) and coalesce((p.perms->>'assign')::boolean, true)
      else false end
    from public.people p where p.user_id = auth.uid() and p.active limit 1), false)
$$;
revoke all on function field_private.can_assign() from public, anon;
grant execute on function field_private.can_assign() to authenticated;

create or replace function field_private.work_assign_rule()
returns trigger language plpgsql set search_path = '' as $$
declare
  now_who text := nullif(new.data->>'who', '');
  was_who text;
begin
  -- Only the app's own signed-in saves are checked. Functions that run as their owner and the server's own jobs are not.
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'UPDATE' then
    was_who := nullif(old.data->>'who', '');
    if now_who is not distinct from was_who then return new; end if;
  elsif now_who is null or now_who = public.my_pid() then
    return new;
  end if;
  if field_private.can_assign() then return new; end if;
  if tg_op = 'INSERT' and new.data->>'status' = 'done' and public.my_role() in ('super', 'admin', 'office') then return new; end if;
  raise exception 'Only the people who give out work can put a job on someone' using errcode = '42501';
end $$;
revoke all on function field_private.work_assign_rule() from public, anon;
grant execute on function field_private.work_assign_rule() to authenticated;

drop trigger if exists work_assign_rule on public.work;
create trigger work_assign_rule before insert or update on public.work
  for each row execute function field_private.work_assign_rule();

alter table public.people drop constraint if exists people_role_check;
alter table public.people add constraint people_role_check
  check (role = any (array['super', 'admin', 'tech', 'office', 'customer', 'sales']));
