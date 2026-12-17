-- Proposal only. Review against an isolated copy before applying.
begin;
alter policy locs_upd on public.locs
  using (public.my_role() in ('super','admin','foreman')
    or (public.my_role() is not null and coalesce(public.my_perm('locs'), false)))
  with check (public.my_role() in ('super','admin','foreman')
    or (public.my_role() is not null and coalesce(public.my_perm('locs'), false)));
alter policy units_tech_update on public.units
  using (public.my_role() = 'tech')
  with check (public.my_role() = 'tech' and public.tech_unit_ok(data->>'loc'));
commit;
