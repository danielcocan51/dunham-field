-- Where the team is (field-v24). Not applied yet: run it only on Daniel's yes.
-- One row per worker with their latest spot while the app is open. The app removes the row
-- when the app is closed or put away, and hides any spot older than 5 minutes. No history is kept.
-- Workers (anyone with my_role(), which leaves out customers) can read every row.
-- A person can only write or remove their own row. Admins can remove any row.
create table if not exists public.live_loc (
  person_id text primary key references public.people(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  acc real,
  at timestamptz not null default now()
);
alter table public.live_loc enable row level security;
drop policy if exists live_loc_read on public.live_loc;
create policy live_loc_read on public.live_loc for select to authenticated using (my_role() is not null);
drop policy if exists live_loc_insert on public.live_loc;
create policy live_loc_insert on public.live_loc for insert to authenticated with check (my_role() is not null and person_id = my_pid());
drop policy if exists live_loc_update on public.live_loc;
create policy live_loc_update on public.live_loc for update to authenticated using (person_id = my_pid()) with check (my_role() is not null and person_id = my_pid());
drop policy if exists live_loc_delete on public.live_loc;
create policy live_loc_delete on public.live_loc for delete to authenticated using (person_id = my_pid() or my_role() in ('super','admin'));
grant select, insert, update, delete on public.live_loc to authenticated;
revoke all on public.live_loc from anon;
do $$ begin
  alter publication supabase_realtime add table public.live_loc;
exception when duplicate_object then null; end $$;
