-- Undo an invoice made from Shifts Completed (field-v54).
-- Undo takes off the orders that were made with the invoice and the jobs that were split off for some units.
-- Until now nobody could delete an order, and only admins could delete a job. These two policies are additive:
--  * an order the office made itself (it has madeBy) can be deleted by the office, admins and super;
--  * a finished job that was split off another job (it has splitFrom) can be deleted by the office with scheduling.
-- Orders a tech sent and every other job stay as before.
-- Rollback: drop policy if exists reports_undo_delete on public.reports; drop policy if exists work_undo_delete on public.work;
create policy reports_undo_delete on public.reports for delete to authenticated
  using (public.my_role() = any (array['super','admin','office']) and data ? 'madeBy');
create policy work_undo_delete on public.work for delete to authenticated
  using (public.my_role() = 'office' and coalesce(public.my_perm('sched'), false)
         and data ? 'splitFrom' and data->>'status' = 'done');
