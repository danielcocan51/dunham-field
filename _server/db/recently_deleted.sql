-- Delete and Recently deleted (field-v55).
-- 1. A trash table: a copy of everything deleted from Orders, kept until someone brings it back. Office, admins and super only.
-- 2. A job, order or part request can be deleted by the office, admins and super only while its copy is listed in the trash.
--    Nothing else about who can delete changes.
-- 3. The office (accounting admin) may change a unit's visit history and status only, nothing else on the unit, so deleting
--    or splitting work can take its visits off the unit (until now only admins could change units).
-- Rollback:
--   drop policy if exists work_trash_delete on public.work; drop policy if exists reports_trash_delete on public.reports;
--   drop policy if exists partreq_trash_delete on public.partreq; drop policy if exists units_office_history on public.units;
--   drop function if exists field_private.in_trash(text,text); drop function if exists field_private.unit_history_ok(text,jsonb);
--   alter publication supabase_realtime drop table public.trash; drop table if exists public.trash;
create table if not exists public.trash (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.trash enable row level security;
grant select, insert, update, delete on public.trash to authenticated;
create policy trash_office on public.trash for all to authenticated
  using (public.my_role() = any (array['super','admin','office']))
  with check (public.my_role() = any (array['super','admin','office']));
alter publication supabase_realtime add table public.trash;

create schema if not exists field_private;
grant usage on schema field_private to authenticated;
create or replace function field_private.in_trash(p_table text, p_id text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.trash t where t.data->'ids'->p_table ? p_id)
$$;
create policy work_trash_delete on public.work for delete to authenticated
  using (public.my_role() = any (array['super','admin','office']) and field_private.in_trash('work', id));
create policy reports_trash_delete on public.reports for delete to authenticated
  using (public.my_role() = any (array['super','admin','office']) and field_private.in_trash('reports', id));
create policy partreq_trash_delete on public.partreq for delete to authenticated
  using (public.my_role() = any (array['super','admin','office']) and field_private.in_trash('partreq', id));

create or replace function field_private.unit_history_ok(p_id text, p_new jsonb)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
declare prior jsonb;
begin
  select data into prior from public.units where id = p_id;
  if not found then return false; end if;
  return (prior - array['history','status','_log']) = (p_new - array['history','status','_log']);
end $$;
create policy units_office_history on public.units for update to authenticated
  using (public.my_role() = 'office' and public.my_acct_admin())
  with check (public.my_role() = 'office' and public.my_acct_admin() and field_private.unit_history_ok(id, data));
