-- Give a job to a teammate (Dec 21, 2026).
-- The sender puts data.offer = {to, by, at, note} on their own job (an ordinary save: it is still their row).
-- The person it is offered to answers here. A tech cannot update a job that is not theirs yet,
-- so this function makes just that one change for them, and nothing else.
--   take = true : who becomes them, the offer goes, the sender gets a "took it" note in _off, a line in moves.
--   take = false: the offer goes, data.offerNo = {by, at, why} for the sender, a line in moves.
-- Run once in the Supabase SQL editor. Undo: drop function public.work_offer_answer(text, boolean, text);

create or replace function public.work_offer_answer(p_id text, p_take boolean, p_why text default '')
returns table(id text, data jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := my_pid();
  r record;
  d jsonb;
  sender text;
  t text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  off jsonb;
begin
  if me is null or my_role() is null then raise exception 'not_allowed'; end if;
  select w.id, w.data, w.updated_at into r from work w where w.id = p_id for update;
  if not found then raise exception 'gone'; end if;
  d := r.data;
  sender := d->>'who';
  if d->'offer' is null or jsonb_typeof(d->'offer') <> 'object'
     or (d->'offer'->>'to') is distinct from me
     or (d->'offer'->>'by') is distinct from sender
     or coalesce(d->>'status','') = 'done' then
    raise exception 'gone';
  end if;
  d := d - 'offer';
  if p_take then
    if d ? 'crew' and exists (select 1 from work x where x.id <> p_id and x.data->>'crew' = d->>'crew' and x.data->>'who' = me) then
      raise exception 'on_crew';
    end if;
    select coalesce(jsonb_agg(e), '[]'::jsonb) into off
      from jsonb_array_elements(case when jsonb_typeof(d->'_off') = 'array' then d->'_off' else '[]'::jsonb end) e
      where e->>'who' is distinct from sender;
    off := off || jsonb_build_array(jsonb_build_object('who', sender, 'at', t, 'by', me, 'to', me, 'took', 1));
    if jsonb_array_length(off) > 5 then
      select jsonb_agg(e order by n) into off from (select e, n from jsonb_array_elements(off) with ordinality a(e, n) order by n desc limit 5) s;
    end if;
    d := (d - '_asg') || jsonb_build_object('who', me, '_off', off);
  else
    d := d || jsonb_build_object('offerNo', jsonb_build_object('by', me, 'at', t, 'why', left(coalesce(p_why, ''), 300)));
  end if;
  d := jsonb_set(d, '{moves}',
        (case when jsonb_typeof(d->'moves') = 'array' then d->'moves' else '[]'::jsonb end)
        || jsonb_build_array(jsonb_build_object('at', t, 'by', me, 'what', 'the job', 'from', coalesce(sender, ''), 'to', me, 'k', case when p_take then 'take' else 'no' end)));
  if jsonb_array_length(d->'moves') > 20 then
    d := jsonb_set(d, '{moves}', (select jsonb_agg(e order by n) from (select e, n from jsonb_array_elements(d->'moves') with ordinality a(e, n) order by n desc limit 20) s));
  end if;
  return query
    update work w set data = d, updated_at = greatest(now(), r.updated_at + interval '1 millisecond'), updated_by = auth.uid()
    where w.id = p_id
    returning w.id, w.data, w.updated_at;
end $$;

revoke all on function public.work_offer_answer(text, boolean, text) from public, anon;
grant execute on function public.work_offer_answer(text, boolean, text) to authenticated;
