-- Give some tasks of a job to a teammate (Dec 21, 2026). Goes with job_offer.sql.
-- The sender puts data.toff = {to, by, at, note, ids:[task ids], g, n} on their own job (an ordinary save).
-- The person it is offered to answers here, since a tech cannot change a job that is not theirs.
--   take = true : the open tasks named in toff.ids leave the sender's job and go to the taker's part of the
--                 same crew (made here if they have none yet, copied the way the app's crewAdd does).
--                 Both jobs get a line in moves.
--   take = false: toff goes, data.toffNo = {by, at, why, n} for the sender, a line in moves.
-- Returns every row it changed or made. Run once in the Supabase SQL editor.
-- Undo: drop function public.work_task_offer_answer(text, boolean, text, text);

create or replace function public.work_task_offer_answer(p_id text, p_take boolean, p_why text default '', p_new_id text default null)
returns table(id text, data jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  me text := my_pid();
  r record;
  mine_id text;
  mine_data jsonb;
  mine_at timestamptz;
  d jsonb;
  nd jsonb;
  sender text;
  t text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  ids jsonb;
  moved jsonb;
  kept jsonb;
  crew text;
  what text;
  n int;
  mv jsonb;
  k text;
begin
  if me is null or my_role() is null then raise exception 'not_allowed'; end if;
  select w.id, w.data, w.updated_at into r from work w where w.id = p_id for update;
  if not found then raise exception 'gone'; end if;
  d := r.data;
  sender := d->>'who';
  if d->'toff' is null or jsonb_typeof(d->'toff') <> 'object'
     or (d->'toff'->>'to') is distinct from me
     or (d->'toff'->>'by') is distinct from sender
     or coalesce(d->>'status','') = 'done' then
    raise exception 'gone';
  end if;
  ids := case when jsonb_typeof(d->'toff'->'ids') = 'array' then d->'toff'->'ids' else '[]'::jsonb end;
  d := d - 'toff';

  if not p_take then
    n := jsonb_array_length(ids);
    d := d || jsonb_build_object('toffNo', jsonb_build_object('by', me, 'at', t, 'why', left(coalesce(p_why, ''), 300), 'n', n));
    what := case when n = 1 then 'a task' else n || ' tasks' end;
    mv := jsonb_build_object('at', t, 'by', me, 'what', what, 'from', coalesce(sender, ''), 'to', me, 'k', 'no');
    d := jsonb_set(d, '{moves}', (case when jsonb_typeof(d->'moves') = 'array' then d->'moves' else '[]'::jsonb end) || jsonb_build_array(mv));
    if jsonb_array_length(d->'moves') > 20 then
      d := jsonb_set(d, '{moves}', (select jsonb_agg(e order by o) from (select e, o from jsonb_array_elements(d->'moves') with ordinality a(e, o) order by o desc limit 20) s));
    end if;
    return query update work w set data = d, updated_at = greatest(now(), r.updated_at + interval '1 millisecond'), updated_by = auth.uid()
      where w.id = p_id returning w.id, w.data, w.updated_at;
    return;
  end if;

  select coalesce(jsonb_agg(e order by o) filter (where (e->>'id') is not null and ids ? (e->>'id') and coalesce((e->>'done')::boolean, false) = false), '[]'::jsonb),
         coalesce(jsonb_agg(e order by o) filter (where not ((e->>'id') is not null and ids ? (e->>'id') and coalesce((e->>'done')::boolean, false) = false)), '[]'::jsonb)
    into moved, kept
    from jsonb_array_elements(case when jsonb_typeof(d->'tasks') = 'array' then d->'tasks' else '[]'::jsonb end) with ordinality a(e, o);
  n := jsonb_array_length(moved);
  if n = 0 then raise exception 'gone'; end if;
  what := case when n = 1 then '"' || left(moved->0->>'t', 80) || '"' else n || ' tasks' end;

  crew := d->>'crew';
  if crew is not null then
    select w.id, w.data, w.updated_at into mine_id, mine_data, mine_at from work w
      where w.id <> p_id and w.data->>'crew' = crew and w.data->>'who' = me and coalesce(w.data->>'status','') <> 'done'
      order by w.id limit 1 for update;
  end if;
  mv := jsonb_build_object('at', t, 'by', me, 'what', what, 'from', coalesce(sender, ''), 'to', me, 'k', 'take');

  if crew is null then
    crew := 'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 10);
    d := d || jsonb_build_object('crew', crew);
  end if;
  d := jsonb_set(d, '{tasks}', kept);
  d := jsonb_set(d, '{moves}', (case when jsonb_typeof(d->'moves') = 'array' then d->'moves' else '[]'::jsonb end) || jsonb_build_array(mv));

  if mine_id is not null then
    nd := mine_data;
    nd := jsonb_set(nd, '{tasks}', (case when jsonb_typeof(nd->'tasks') = 'array' then nd->'tasks' else '[]'::jsonb end) || moved);
    nd := jsonb_set(nd, '{moves}', (case when jsonb_typeof(nd->'moves') = 'array' then nd->'moves' else '[]'::jsonb end) || jsonb_build_array(mv));
  else
    if p_new_id is null or length(p_new_id) < 6 or length(p_new_id) > 40 or p_new_id !~ '^[A-Za-z0-9_-]+$' or exists (select 1 from work x where x.id = p_new_id) then
      raise exception 'bad_id';
    end if;
    nd := jsonb_build_object('id', p_new_id, 'title', d->'title', 'loc', coalesce(d->'loc', 'null'::jsonb), 'units', '[]'::jsonb, 'date', d->'date',
      'who', me, 'urgent', coalesce(d->'urgent', 'false'::jsonb), 'ot', coalesce(d->'ot', 'false'::jsonb), 'repeat', 0, 'repeatWk', 0,
      'status', 'todo', 'checks', '{}'::jsonb, 'hours', '', 'parts', '[]'::jsonb, 'notes', '', 'tasks', moved, 'crew', crew,
      'moves', jsonb_build_array(mv));
    foreach k in array array['wt', 'tt', 'instr', 'unote', 'xb', 'xp', 'quote'] loop
      if d ? k and d->k <> 'null'::jsonb then nd := nd || jsonb_build_object(k, d->k); end if;
    end loop;
  end if;
  if jsonb_array_length(d->'moves') > 20 then
    d := jsonb_set(d, '{moves}', (select jsonb_agg(e order by o) from (select e, o from jsonb_array_elements(d->'moves') with ordinality a(e, o) order by o desc limit 20) s));
  end if;
  if jsonb_array_length(nd->'moves') > 20 then
    nd := jsonb_set(nd, '{moves}', (select jsonb_agg(e order by o) from (select e, o from jsonb_array_elements(nd->'moves') with ordinality a(e, o) order by o desc limit 20) s));
  end if;

  return query update work w set data = d, updated_at = greatest(now(), r.updated_at + interval '1 millisecond'), updated_by = auth.uid()
    where w.id = p_id returning w.id, w.data, w.updated_at;
  if mine_id is not null then
    return query update work w set data = nd, updated_at = greatest(now(), mine_at + interval '1 millisecond'), updated_by = auth.uid()
      where w.id = mine_id returning w.id, w.data, w.updated_at;
  else
    return query insert into work as w (id, data, updated_at, updated_by) values (p_new_id, nd, now(), auth.uid())
      returning w.id, w.data, w.updated_at;
  end if;
end $$;

revoke all on function public.work_task_offer_answer(text, boolean, text, text) from public, anon;
grant execute on function public.work_task_offer_answer(text, boolean, text, text) to authenticated;
