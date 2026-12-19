-- Additive: map-only access does not grant location or survey CRUD.
-- Rollback: drop policies locs_map_update/units_map_update; drop the two
-- field_private functions. Existing role policies are unchanged.
create schema if not exists field_private;
grant usage on schema field_private to authenticated;

create or replace function field_private.map_location_ok(p_id text, p_new jsonb)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
declare prior jsonb;
begin
  if auth.uid() is null or public.my_perm('maps') is distinct from true then return false; end if;
  select data into prior from public.locs where id=p_id;
  if not found or prior->>'archived'='true' then return false; end if;
  if p_new ? 'id' and p_new->>'id' is distinct from p_id then return false; end if;
  return (prior - array['id','map','plan','siteBuildings','buildingUnits','_log']) =
         (p_new - array['id','map','plan','siteBuildings','buildingUnits','_log']);
end $$;

create or replace function field_private.map_unit_ok(p_id text, p_new jsonb)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
declare prior jsonb;
begin
  if auth.uid() is null or public.my_perm('maps') is distinct from true then return false; end if;
  select data into prior from public.units where id=p_id;
  if not found or prior->>'retired'='true' then return false; end if;
  if not exists (select 1 from public.locs where id=prior->>'loc' and coalesce(data->>'archived','false')<>'true') then return false; end if;
  if p_new ? 'id' and p_new->>'id' is distinct from p_id then return false; end if;
  return (prior - array['id','x','y','lv','labelOffset','_log']) =
         (p_new - array['id','x','y','lv','labelOffset','_log']);
end $$;
revoke all on function field_private.map_location_ok(text,jsonb) from public, anon;
revoke all on function field_private.map_unit_ok(text,jsonb) from public, anon;
grant execute on function field_private.map_location_ok(text,jsonb) to authenticated;
grant execute on function field_private.map_unit_ok(text,jsonb) to authenticated;
create policy locs_map_update on public.locs for update to authenticated
using ((select public.my_perm('maps')) is true and coalesce(data->>'archived','false')<>'true')
with check (field_private.map_location_ok(id,data));
create policy units_map_update on public.units for update to authenticated
using ((select public.my_perm('maps')) is true and coalesce(data->>'retired','false')<>'true')
with check (field_private.map_unit_ok(id,data));
