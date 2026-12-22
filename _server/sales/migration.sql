-- Dunham Field sales platform. Run once, as one transaction.
-- Adds: sales agents, lead owners with a time limit, website leads, texts, emails, calls, campaigns,
-- commercial door knocking routes, visits and appointments. Nothing here sends anything by itself:
-- texts, emails, browser calls, AI replies and the website feed all start switched off.
-- Rules live here, in the database, so the app and the server function cannot skip them.
begin;

/* ---------- 1. People: the sales role ---------- */
alter table public.people drop constraint people_role_check;
alter table public.people add constraint people_role_check check (role = any (array['super','admin','foreman','tech','office','customer','sales']));

-- Sales agents are kept out of jobs, customers, prices and the team list, the same way customers are.
create or replace function public.my_role() returns text language sql stable security definer set search_path to 'public' as $$
  select role from public.people where user_id = auth.uid() and active and role not in ('customer','sales') $$;
create or replace function public.my_acct_admin() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select acct_admin or it or role in ('super','admin') from public.people where user_id = auth.uid() and active and role not in ('customer','sales')), false) $$;
create or replace function public.my_can_survey() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select can_survey from public.people where user_id = auth.uid() and active and role not in ('customer','sales')), false) $$;
create or replace function public.my_perm(k text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select (select (perms->>k)::boolean from public.people where user_id = auth.uid() and active and role not in ('customer','sales') limit 1) $$;
create or replace function public.my_price_read() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select role in ('super','admin','office') or it or (role = 'foreman' and can_price) from public.people where user_id = auth.uid() and active and role not in ('customer','sales')), false) $$;

-- manager: the owner and admins. agent: the sales role, or a teammate given Sales by a manager.
create function public.sales_level() returns text language sql stable security definer set search_path to '' as $$
  select case when role in ('super','admin') then 'manager' when role = 'sales' or perms @> '{"sales":true}' then 'agent' end
  from public.people where user_id = auth.uid() and active and role <> 'customer' $$;

/* ---------- 2. Tables ---------- */
create function public.sales_e164(p text) returns text language sql immutable parallel safe set search_path to '' as $$
  select case when p is null then null
    when btrim(p) ~ '^\+' and regexp_replace(split_part(lower(p),'x',1),'[^0-9]','','g') ~ '^[1-9][0-9]{7,14}$' then '+' || regexp_replace(split_part(lower(p),'x',1),'[^0-9]','','g')
    when d ~ '^[2-9][0-9]{9}$' then '+1' || d when d ~ '^1[2-9][0-9]{9}$' then '+' || d end
  from (select regexp_replace(regexp_replace(lower(coalesce(p,'')),'(ext|x|#).*$',''),'[^0-9]','','g') d) z $$;

create table public.sales_settings (id int primary key default 1 check (id = 1), data jsonb not null default '{}', updated_at timestamptz not null default now(), updated_by text);
insert into public.sales_settings(id) values (1);
create function public.sales_cfg() returns jsonb language sql stable security definer set search_path to '' as $$
  select '{"owner_days":30,"owner_touch":false,"self_claim":true,"claim_max":60,"agent_prices":false,"web_owner":"open",
    "web_on":false,"text_on":false,"email_on":false,"call_on":false,"ai_on":false,"ai_model":"claude-haiku-5-5",
    "ai":{"info":"draft","quote":"draft","booking":"draft","followup":"draft","other":"draft"},"ai_about":"",
    "test_mode":true,"test_to":[],"text_day_max":100,"email_day_max":100,"dial_start":9,"dial_end":18,"dial_tries":3,
    "postal":"","from_name":"Dunham HVAC","reply_to":"","contract_lead_days":60}'::jsonb
    || coalesce((select data from public.sales_settings where id = 1), '{}'::jsonb) $$;

create table public.sales_agents (person text primary key references public.people(id) on delete cascade, takes_leads boolean not null default true, in_rotation boolean not null default true,
  zips text[] not null default '{}', days int[] not null default '{1,2,3,4,5}', start_h int not null default 8 check (start_h between 0 and 23), end_h int not null default 17 check (end_h between 1 and 24),
  start_place text not null default '' check (length(start_place) <= 300), start_lat double precision, start_lng double precision, last_assigned_at timestamptz);

alter table public.sales_leads alter column updated_by drop not null;
alter table public.sales_leads
  add column owner text references public.people(id) on delete set null,
  add column owner_since timestamptz, add column owner_until timestamptz, add column owner_days int,
  add column source text not null default 'manual' check (length(source) <= 40),
  add column created_at timestamptz not null default now(), add column last_at timestamptz,
  add column commercial boolean not null default true,
  add column btype text not null default '' check (length(btype) <= 80),
  add column ask_for text not null default '' check (length(ask_for) <= 160),
  add column hours text not null default '' check (length(hours) <= 160),
  add column equipment text not null default '' check (length(equipment) <= 1000),
  add column contract text not null default '' check (contract in ('','none','has')),
  add column contract_with text not null default '' check (length(contract_with) <= 160), add column contract_until date,
  add column no_door boolean not null default false, add column door_at timestamptz, add column door_out text,
  add column lat double precision, add column lng double precision, add column geo_addr text,
  add column site text,
  add column phone_e164 text generated always as (public.sales_e164(phone)) stored,
  add column email_key text generated always as (nullif(lower(btrim(email)),'')) stored;
-- The leads already here keep the date they were last touched as the date they came in. Nobody owns them yet.
alter table public.sales_leads disable trigger user;
update public.sales_leads set created_at = updated_at;
alter table public.sales_leads enable trigger user;
create index sales_leads_owner on public.sales_leads(owner); create index sales_leads_phone on public.sales_leads(phone_e164); create index sales_leads_email on public.sales_leads(email_key);

create table public.sales_consents (id uuid primary key default gen_random_uuid(), lead uuid not null references public.sales_leads(id) on delete cascade, channel text not null check (channel in ('sms','email','call')),
  purpose text not null check (purpose in ('inquiry','marketing')), address text not null, source text not null default '', evidence text not null check (length(btrim(evidence)) between 3 and 2000), by text, at timestamptz not null default now(), revoked_at timestamptz);
create index on public.sales_consents(lead);
-- A block follows the phone number or address, not the lead, so deleting or re-importing a lead never undoes a STOP.
create table public.sales_blocks (id uuid primary key default gen_random_uuid(), address text not null, channel text not null check (channel in ('sms','email','call','all')), reason text not null, lead uuid, by text, at timestamptz not null default now(), unique (address, channel));

create table public.sales_campaigns (id uuid primary key default gen_random_uuid(), name text not null check (length(btrim(name)) between 1 and 120), kind text not null check (kind in ('text','email','dial')), status text not null default 'draft' check (status in ('draft','running','paused','done')),
  subject text not null default '' check (length(subject) <= 200), body text not null default '' check (length(body) <= 6000), steps jsonb not null default '[]', win_start int not null default 9 check (win_start between 8 and 19), win_end int not null default 17 check (win_end between 9 and 20), weekends boolean not null default false,
  per_hour int not null default 30 check (per_hour between 1 and 200), by text, created_at timestamptz not null default now(), started_at timestamptz, check (win_end > win_start));
create table public.sales_targets (id uuid primary key default gen_random_uuid(), campaign uuid not null references public.sales_campaigns(id) on delete cascade, lead uuid not null references public.sales_leads(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','sending','done','replied','skipped','stopped')), step int not null default 0, tries int not null default 0, next_at timestamptz not null default now(), outcome text, why text, locked_by text, locked_until timestamptz, at timestamptz, created_at timestamptz not null default now(), unique (campaign, lead));
create index on public.sales_targets(lead); create index on public.sales_targets(campaign, status, next_at);

create table public.sales_messages (id uuid primary key default gen_random_uuid(), lead uuid not null references public.sales_leads(id) on delete cascade, channel text not null check (channel in ('sms','email','form')), dir text not null check (dir in ('in','out')),
  status text not null check (status in ('received','draft','replaced','queued','sending','sent','delivered','failed','uncertain','held','cancelled','outside')), kind text not null default 'manual' check (kind in ('manual','campaign','ai','system')),
  to_addr text, from_addr text, subject text not null default '', body text not null, by text, class text, why text, campaign uuid references public.sales_campaigns(id) on delete set null, target uuid references public.sales_targets(id) on delete set null,
  provider_id text unique, token uuid not null unique default gen_random_uuid(), error text, ai text, send_at timestamptz not null default now(), claimed_at timestamptz, sent_at timestamptz, read_at timestamptz, created_at timestamptz not null default now());
create index on public.sales_messages(lead, created_at); create index on public.sales_messages(status, send_at);

create table public.sales_calls (id uuid primary key default gen_random_uuid(), lead uuid references public.sales_leads(id) on delete cascade, by text, dir text not null default 'out' check (dir in ('in','out')), mode text not null default 'phone' check (mode in ('phone','browser')),
  outcome text, note text not null default '', seconds int, provider_id text unique, target uuid references public.sales_targets(id) on delete set null, at timestamptz not null default now());
create index on public.sales_calls(lead, at);
create table public.sales_templates (id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('text','email','call')), name text not null check (length(btrim(name)) between 1 and 80), subject text not null default '', body text not null check (length(body) between 1 and 6000), by text, updated_at timestamptz not null default now());
create table public.sales_submissions (id uuid primary key default gen_random_uuid(), form text not null, received_at timestamptz not null default now(), hash text not null unique, data jsonb not null, status text not null check (status in ('lead','spam','test','ignored')), why text, lead uuid references public.sales_leads(id) on delete set null);
create table public.sales_events (id bigint generated always as identity primary key, lead uuid references public.sales_leads(id) on delete cascade, kind text not null, by text, note text not null default '', data jsonb not null default '{}', at timestamptz not null default now());
create index on public.sales_events(lead, at);
create table public.sales_routes (id uuid primary key default gen_random_uuid(), name text not null check (length(btrim(name)) between 1 and 120), day date not null, people text[] not null check (cardinality(people) between 1 and 12), start_place text not null default '', start_lat double precision, start_lng double precision,
  round_trip boolean not null default false, miles numeric, status text not null default 'planned' check (status in ('planned','done')), by text, created_at timestamptz not null default now());
create table public.sales_stops (id uuid primary key default gen_random_uuid(), route uuid not null references public.sales_routes(id) on delete cascade, lead uuid not null references public.sales_leads(id) on delete cascade, pos int not null, status text not null default 'todo' check (status in ('todo','done','skipped')), at timestamptz, unique (route, lead));
create index on public.sales_stops(lead);
create table public.sales_visits (id uuid primary key default gen_random_uuid(), lead uuid not null references public.sales_leads(id) on delete cascade, stop uuid references public.sales_stops(id) on delete set null, by text, outcome text not null, note text not null default '', data jsonb not null default '{}', at timestamptz not null default now());
create index on public.sales_visits(lead, at);
create table public.sales_appts (id uuid primary key default gen_random_uuid(), lead uuid not null references public.sales_leads(id) on delete cascade, who text not null, at timestamptz not null, mins int not null default 60 check (mins between 5 and 600), kind text not null default 'visit' check (kind in ('call','visit')), note text not null default '',
  status text not null default 'booked' check (status in ('booked','done','cancelled')), by text, created_at timestamptz not null default now());
create index on public.sales_appts(lead); create index on public.sales_appts(who, at);

/* ---------- 3. Who sees and changes a lead ---------- */
create function public.sales_live(l public.sales_leads) returns boolean language sql stable set search_path to '' as $$
  select l.owner is not null and (l.owner_until is null or l.owner_until > now() or l.stage = 'Won') $$;
-- On a route together: everyone going sees that stop's lead from two days before until a week after the day.
create function public.sales_on_route(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.sales_stops s join public.sales_routes r on r.id = s.route where s.lead = p_lead and public.my_pid() = any (r.people) and r.day between (now() at time zone 'America/Los_Angeles')::date - 7 and (now() at time zone 'America/Los_Angeles')::date + 2) $$;
create function public.sales_can(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select case public.sales_level() when 'manager' then true when 'agent' then (not public.sales_live(l) or l.owner = public.my_pid() or public.sales_on_route(l.id)) else false end from public.sales_leads l where l.id = p_lead), false) $$;
create function public.sales_own(p_lead uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select case public.sales_level() when 'manager' then true when 'agent' then l.owner = public.my_pid() and public.sales_live(l) else false end from public.sales_leads l where l.id = p_lead), false) $$;

drop policy sales_team on public.sales_leads;
create policy sales_read on public.sales_leads for select to authenticated using (case (select public.sales_level()) when 'manager' then true when 'agent' then (owner is null or owner = (select public.my_pid()) or (owner_until <= now() and stage <> 'Won') or public.sales_on_route(id)) else false end);
create policy sales_add on public.sales_leads for insert to authenticated with check ((select public.sales_level()) is not null);
create policy sales_change on public.sales_leads for update to authenticated
  using (case (select public.sales_level()) when 'manager' then true when 'agent' then owner = (select public.my_pid()) and (owner_until is null or owner_until > now() or stage = 'Won') else false end)
  with check (case (select public.sales_level()) when 'manager' then true when 'agent' then owner = (select public.my_pid()) else false end);
-- The app may write what a person types. Owner, source and map spot only change through the functions below.
revoke all on public.sales_leads from anon, authenticated;
grant select on public.sales_leads to authenticated;
grant insert (id, company, contact, phone, email, address, stage, notes, follow_up, diagnostics, cleanings, diagnostic_rate, cleaning_rate, commercial, btype, ask_for, hours, equipment, contract, contract_with, contract_until) on public.sales_leads to authenticated;
grant update (company, contact, phone, email, address, stage, notes, follow_up, diagnostics, cleanings, diagnostic_rate, cleaning_rate, commercial, btype, ask_for, hours, equipment, contract, contract_with, contract_until, no_door) on public.sales_leads to authenticated;

create function public.sales_until(p_days int) returns timestamptz language sql stable set search_path to '' as $$ select case when coalesce(p_days,0) > 0 then now() + make_interval(days => p_days) end $$;
create function public.sales_log(p_lead uuid, p_kind text, p_note text default '', p_data jsonb default '{}') returns void language sql security definer set search_path to '' as $$
  insert into public.sales_events(lead, kind, by, note, data) values (p_lead, p_kind, public.my_pid(), left(coalesce(p_note,''),2000), coalesce(p_data,'{}')) $$;

create or replace function public.stamp_sales_lead() returns trigger language plpgsql security definer set search_path to '' as $$
declare lvl text := public.sales_level(); c jsonb := public.sales_cfg(); meta text[] := array['owner','owner_since','owner_until','owner_days','last_at','lat','lng','geo_addr','site','door_at','door_out','updated_at','updated_by','revision','phone_e164','email_key'];
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    if lvl = 'agent' and new.owner is null then new.owner := public.my_pid(); new.owner_since := now(); new.owner_days := (c->>'owner_days')::int; new.owner_until := public.sales_until(new.owner_days); end if;
    if lvl = 'agent' and not (c->>'agent_prices')::boolean then new.diagnostic_rate := null; new.cleaning_rate := null; end if;
  else
    new.id := old.id; new.created_at := old.created_at;
    if lvl = 'agent' and not (c->>'agent_prices')::boolean then new.diagnostic_rate := old.diagnostic_rate; new.cleaning_rate := old.cleaning_rate; end if;
    if new.address is distinct from old.address and new.lat is not distinct from old.lat then new.lat := null; new.lng := null; new.geo_addr := null; end if;
    -- Owner, map and activity changes do not count as an edit, so they never make someone's open form clash.
    if (to_jsonb(new) - meta) = (to_jsonb(old) - meta) then new.revision := old.revision; new.updated_at := old.updated_at; new.updated_by := old.updated_by; return new; end if;
  end if;
  new.updated_by := coalesce(auth.uid(), new.updated_by); new.updated_at := now(); new.revision := gen_random_uuid();
  return new;
end $$;
create function public.sales_lead_after() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_op = 'INSERT' then perform public.sales_log(new.id, 'created', new.source);
    if new.owner is not null then perform public.sales_log(new.id, 'owner', '', jsonb_build_object('to', new.owner, 'until', new.owner_until, 'how', 'added')); end if;
  elsif new.stage is distinct from old.stage then perform public.sales_log(new.id, 'stage', old.stage || ' to ' || new.stage, jsonb_build_object('from', old.stage, 'to', new.stage)); end if;
  return null;
end $$;
create trigger sales_after after insert or update on public.sales_leads for each row execute function public.sales_lead_after();

/* ---------- 4. Owners ---------- */
create function public.sales_set_owner(p_lead uuid, p_to text, p_until timestamptz, p_days int, p_how text) returns void language plpgsql security definer set search_path to '' as $$
declare o text;
begin
  select owner into o from public.sales_leads where id = p_lead for update;
  if not found then return; end if;
  update public.sales_leads set owner = p_to, owner_since = case when p_to is null then null when p_to is not distinct from o then owner_since else now() end, owner_until = case when p_to is null then null else p_until end, owner_days = case when p_to is null then null else p_days end where id = p_lead;
  perform public.sales_log(p_lead, 'owner', '', jsonb_build_object('from', o, 'to', p_to, 'until', case when p_to is null then null else p_until end, 'how', p_how));
end $$;
create function public.sales_sweep() returns int language plpgsql security definer set search_path to '' as $$
declare r record; n int := 0;
begin
  for r in select id from public.sales_leads where owner is not null and owner_until <= now() and stage <> 'Won' for update skip locked loop
    perform public.sales_set_owner(r.id, null, null, null, 'time ran out'); n := n + 1; end loop;
  -- Someone removed from the team no longer holds leads.
  for r in select l.id from public.sales_leads l join public.people p on p.id = l.owner where not p.active for update of l skip locked loop
    perform public.sales_set_owner(r.id, null, null, null, 'left the team'); n := n + 1; end loop;
  return n;
end $$;
create function public.sales_is_seller(p text) returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.people where id = p and active and (role in ('super','admin','sales') or (role <> 'customer' and perms @> '{"sales":true}'))) $$;
-- Managers hand leads to anyone, for as long as they pick. Agents can only give back their own.
create function public.sales_assign(p_leads uuid[], p_to text, p_until timestamptz default null, p_days int default null) returns int language plpgsql security definer set search_path to '' as $$
declare lvl text := public.sales_level(); x uuid; n int := 0; u timestamptz;
begin
  if lvl is null or cardinality(p_leads) > 1000 then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_to is not null and (lvl <> 'manager' or not public.sales_is_seller(p_to)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_until is not null and p_until <= now() then raise exception 'that date has passed'; end if;
  if p_days is not null and p_days not between 1 and 3650 then raise exception 'bad length'; end if;
  u := coalesce(p_until, public.sales_until(p_days));
  foreach x in array p_leads loop
    if lvl = 'agent' and not public.sales_own(x) then continue; end if;
    perform public.sales_set_owner(x, p_to, u, p_days, case when p_to is null then 'given back' else 'assigned' end); n := n + 1;
  end loop;
  return n;
end $$;
create function public.sales_claim(p_lead uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare lvl text := public.sales_level(); c jsonb := public.sales_cfg(); l public.sales_leads; me text := public.my_pid(); held int;
begin
  if lvl is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if lvl = 'agent' and not (c->>'self_claim')::boolean then return '{"ok":false,"code":"claim_off"}'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sales-claim-' || me, 0));
  select * into l from public.sales_leads where id = p_lead for update;
  if not found then return '{"ok":false,"code":"gone"}'; end if;
  if public.sales_live(l) then return jsonb_build_object('ok', l.owner = me, 'code', 'taken'); end if;
  select count(*) into held from public.sales_leads x where x.owner = me and public.sales_live(x) and x.stage not in ('Won','Closed');
  if lvl = 'agent' and held >= (c->>'claim_max')::int then return jsonb_build_object('ok', false, 'code', 'too_many', 'max', (c->>'claim_max')::int); end if;
  perform public.sales_set_owner(p_lead, me, public.sales_until((c->>'owner_days')::int), (c->>'owner_days')::int, 'claimed');
  return '{"ok":true}';
end $$;
-- Who gets a new lead: by ZIP area first (longest match), then whose turn it is.
create function public.sales_pick_owner(p_address text) returns text language plpgsql security definer set search_path to '' as $$
declare c jsonb := public.sales_cfg(); z text := (regexp_match(coalesce(p_address,''), '(\d{5})(?:-\d{4})?\s*(?:,?\s*(?:usa|united states))?\s*$', 'i'))[1]; who text; w text := c->>'web_owner';
begin
  if w = 'open' or w is null then return null; end if;
  if w <> 'rotate' then return case when public.sales_is_seller(w) then w end; end if;
  perform pg_advisory_xact_lock(hashtextextended('sales-rotate', 0));
  if z is not null then
    select a.person into who from public.sales_agents a where a.takes_leads and public.sales_is_seller(a.person) and exists (select 1 from unnest(a.zips) q where q <> '' and left(z, length(q)) = q)
      order by (select max(length(q)) from unnest(a.zips) q where q <> '' and left(z, length(q)) = q) desc, a.last_assigned_at nulls first, a.person limit 1;
  end if;
  if who is null then select a.person into who from public.sales_agents a where a.takes_leads and a.in_rotation and public.sales_is_seller(a.person) order by a.last_assigned_at nulls first, a.person limit 1; end if;
  if who is not null then update public.sales_agents set last_assigned_at = clock_timestamp() where person = who; end if;
  return who;
end $$;
create function public.sales_touch(p_lead uuid) returns void language plpgsql security definer set search_path to '' as $$
declare t boolean := (public.sales_cfg()->>'owner_touch')::boolean;
begin
  update public.sales_leads set last_at = now(), stage = case when stage = 'New' then 'Contacted' else stage end,
    owner_until = case when t and owner = public.my_pid() and owner_until is not null and owner_days is not null then greatest(owner_until, public.sales_until(owner_days)) else owner_until end where id = p_lead;
end $$;

/* ---------- 5. Consent, blocks and the send checks ---------- */
create function public.sales_addr(l public.sales_leads, p_channel text) returns text language sql stable set search_path to '' as $$ select case when p_channel = 'email' then case when l.email_key ~ '^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$' then l.email_key end else l.phone_e164 end $$;
create function public.sales_blocked(p_addr text, p_channel text) returns boolean language sql stable security definer set search_path to '' as $$ select exists (select 1 from public.sales_blocks where address = p_addr and channel in (p_channel, 'all')) $$;
-- null means it may go. Otherwise a short reason the app turns into plain words.
create function public.sales_check(l public.sales_leads, p_channel text, p_campaign boolean) returns text language plpgsql stable security definer set search_path to '' as $$
declare a text := public.sales_addr(l, p_channel);
begin
  if a is null then return case when p_channel = 'email' then 'no_email' else 'no_phone' end; end if;
  if public.sales_blocked(a, p_channel) then return 'blocked'; end if;
  if (p_channel = 'sms' or (p_channel = 'email' and p_campaign)) and not exists (select 1 from public.sales_consents k where k.lead = l.id and k.channel = p_channel and k.address = a and k.revoked_at is null and (not p_campaign or k.purpose = 'marketing')) then return 'no_consent'; end if;
  return null;
end $$;
create function public.sales_do_block(p_addr text, p_channel text, p_reason text, p_lead uuid) returns void language plpgsql security definer set search_path to '' as $$
begin
  if p_addr is null then return; end if;
  insert into public.sales_blocks(address, channel, reason, lead, by) values (p_addr, p_channel, p_reason, p_lead, public.my_pid()) on conflict (address, channel) do update set reason = excluded.reason, at = now();
  update public.sales_consents set revoked_at = now() where address = p_addr and (channel = p_channel or p_channel = 'all') and revoked_at is null;
  update public.sales_messages set status = 'cancelled', error = 'blocked' where to_addr = p_addr and status in ('queued','draft') and (channel = p_channel or p_channel = 'all');
  update public.sales_targets t set status = 'stopped', why = 'blocked' from public.sales_campaigns c, public.sales_leads l where c.id = t.campaign and l.id = t.lead and t.status = 'queued' and (l.phone_e164 = p_addr or l.email_key = p_addr) and (p_channel = 'all' or c.kind = case p_channel when 'sms' then 'text' when 'call' then 'dial' else 'email' end);
end $$;
create function public.sales_block(p_lead uuid, p_channel text, p_on boolean) returns void language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads; a text;
begin
  if not public.sales_own(p_lead) or p_channel not in ('sms','email','call') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into l from public.sales_leads where id = p_lead; a := public.sales_addr(l, p_channel);
  if a is null then return; end if;
  if p_on then perform public.sales_do_block(a, p_channel, 'asked us to stop', p_lead);
  else -- A STOP or unsubscribe can only be undone by the person themselves.
    if public.sales_level() <> 'manager' or exists (select 1 from public.sales_blocks where address = a and channel in (p_channel,'all') and reason in ('stop','unsubscribed','complaint')) then raise exception 'only they can undo this' using errcode = '42501'; end if;
    delete from public.sales_blocks where address = a and channel in (p_channel,'all');
  end if;
  perform public.sales_log(p_lead, 'block', case when p_on then 'Do not contact: ' else 'Can contact again: ' end || p_channel);
end $$;
create function public.sales_consent(p_lead uuid, p_channel text, p_purpose text, p_evidence text) returns void language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads; a text;
begin
  if not public.sales_own(p_lead) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into l from public.sales_leads where id = p_lead; a := public.sales_addr(l, p_channel);
  if a is null then raise exception 'no address'; end if;
  if length(btrim(coalesce(p_evidence,''))) < 8 then raise exception 'say how they agreed'; end if;
  if public.sales_blocked(a, p_channel) then raise exception 'blocked'; end if;
  insert into public.sales_consents(lead, channel, purpose, address, source, evidence, by) values (p_lead, p_channel, p_purpose, a, 'recorded by hand', left(btrim(p_evidence),2000), public.my_pid());
  perform public.sales_log(p_lead, 'consent', p_channel || ' ' || p_purpose);
end $$;

/* ---------- 6. Messages ---------- */
create function public.sales_first(p text) returns text language sql immutable set search_path to '' as $$
  select case when btrim(coalesce(p,'')) ~ '^[A-Z][a-z''-]+( [A-Z][A-Za-z''.-]+){1,2}$' and p !~* '\m(office|manager|management|leasing|team|property|properties|desk|department|service|services|facility|facilities|center|centre|plaza|owner|maintenance|sales|info|front|building|group|company|inc|llc|tenant)\M' then split_part(btrim(p),' ',1) else 'there' end $$;
create function public.sales_fill(p_text text, l public.sales_leads, p_by text) returns text language sql stable security definer set search_path to '' as $$
  select replace(replace(replace(replace(p_text, '{first}', public.sales_first(l.contact)), '{company}', l.company), '{agent}', coalesce((select split_part(name,' ',1) from public.people where id = p_by),'Dunham HVAC')), '{phone}', coalesce((select nullif(phone,'') from public.people where id = p_by),'(951) 312-5767')) $$;
create function public.sales_new_out(l public.sales_leads, p_channel text, p_subject text, p_body text, p_at timestamptz, p_kind text, p_by text, p_campaign uuid, p_target uuid) returns uuid language plpgsql security definer set search_path to '' as $$
declare b text := btrim(p_body); i uuid;
begin
  -- The first text anyone gets from us says who we are and how to stop.
  if p_channel = 'sms' and b !~* '\mstop\M' and not exists (select 1 from public.sales_messages where lead = l.id and channel = 'sms' and dir = 'out' and status in ('queued','sending','sent','delivered','uncertain')) then
    b := case when b ~* 'dunham' then b else 'Dunham HVAC: ' || b end || ' Reply STOP to opt out.'; end if;
  insert into public.sales_messages(lead, channel, dir, status, kind, to_addr, subject, body, by, campaign, target, send_at) values (l.id, p_channel, 'out', 'queued', p_kind, public.sales_addr(l, p_channel), left(coalesce(p_subject,''),200), b, p_by, p_campaign, p_target, coalesce(p_at, now())) returning id into i;
  return i;
end $$;
create function public.sales_queue(p_lead uuid, p_channel text, p_subject text, p_body text, p_send_at timestamptz default null, p_draft uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads; c jsonb := public.sales_cfg(); code text; i uuid;
begin
  if not public.sales_own(p_lead) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_channel not in ('sms','email') or length(btrim(coalesce(p_body,''))) = 0 or length(p_body) > (case when p_channel = 'sms' then 1500 else 6000 end) then return '{"ok":false,"code":"bad_text"}'; end if;
  if p_channel = 'email' and length(btrim(coalesce(p_subject,''))) = 0 then return '{"ok":false,"code":"no_subject"}'; end if;
  select * into l from public.sales_leads where id = p_lead;
  code := public.sales_check(l, p_channel, false);
  if code is null and not (c->>case when p_channel = 'sms' then 'text_on' else 'email_on' end)::boolean then code := 'channel_off'; end if;
  if code is null and p_channel = 'email' and btrim(c->>'postal') = '' then code := 'no_postal'; end if;
  if code is not null then return jsonb_build_object('ok', false, 'code', code); end if;
  if p_draft is not null then update public.sales_messages set status = 'replaced' where id = p_draft and lead = p_lead and status = 'draft'; if not found then return '{"ok":false,"code":"draft_gone"}'; end if; end if;
  i := public.sales_new_out(l, p_channel, p_subject, p_body, p_send_at, 'manual', public.my_pid(), null, null);
  return jsonb_build_object('ok', true, 'id', i);
end $$;
create function public.sales_message_act(p_id uuid, p_act text) returns boolean language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages;
begin
  select * into m from public.sales_messages where id = p_id for update;
  if not found or not public.sales_own(m.lead) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_act = 'cancel' and m.status in ('queued','draft','held') then
    update public.sales_messages set status = 'cancelled' where id = p_id;
    update public.sales_targets set status = 'stopped', why = 'cancelled' where id = m.target;
    return true; end if;
  return false;
end $$;
-- A text or email someone sent from their own phone or mail app, kept in the history.
create function public.sales_outside(p_lead uuid, p_channel text, p_subject text, p_body text) returns void language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads;
begin
  if not public.sales_own(p_lead) or p_channel not in ('sms','email') then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into l from public.sales_leads where id = p_lead;
  if public.sales_blocked(public.sales_addr(l, p_channel), p_channel) then raise exception 'blocked'; end if;
  insert into public.sales_messages(lead, channel, dir, status, to_addr, subject, body, by, sent_at) values (p_lead, p_channel, 'out', 'outside', public.sales_addr(l, p_channel), left(coalesce(p_subject,''),200), left(p_body,6000), public.my_pid(), now());
  perform public.sales_touch(p_lead);
end $$;
create function public.sales_read(p_lead uuid) returns void language plpgsql security definer set search_path to '' as $$
begin if public.sales_own(p_lead) then update public.sales_messages set read_at = now() where lead = p_lead and dir = 'in' and read_at is null; end if; end $$;

create function public.sales_la_hour() returns int language sql stable set search_path to '' as $$ select extract(hour from now() at time zone 'America/Los_Angeles')::int $$;
create function public.sales_la_at(p_days int, p_hour int) returns timestamptz language sql stable set search_path to '' as $$ select (((now() at time zone 'America/Los_Angeles')::date + p_days)::timestamp + make_interval(hours => p_hour)) at time zone 'America/Los_Angeles' $$;
-- The sender asks for work here. Every rule is checked again at this moment, not only when it was written.
create function public.sales_claim_messages(p_limit int default 20) returns jsonb language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages; l public.sales_leads; c jsonb := public.sales_cfg(); code text; h int := public.sales_la_hour(); used int; cap int; done jsonb := '[]'; n int := 0; p record;
begin
  perform pg_advisory_xact_lock(hashtextextended('sales-send', 0));
  update public.sales_messages set status = 'uncertain', error = 'no_answer' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  for m in select * from public.sales_messages where status = 'queued' and send_at <= now() order by send_at, created_at for update skip locked loop
    exit when n >= p_limit;
    if not (c->>case when m.channel = 'sms' then 'text_on' else 'email_on' end)::boolean then continue; end if;
    if m.campaign is not null and not exists (select 1 from public.sales_campaigns where id = m.campaign and status in ('running','done')) then continue; end if;
    select * into l from public.sales_leads where id = m.lead;
    code := public.sales_check(l, m.channel, m.kind = 'campaign');
    if code is null and public.sales_addr(l, m.channel) is distinct from m.to_addr then code := 'address_changed'; end if;
    if code is null and m.channel = 'email' and btrim(c->>'postal') = '' then code := 'no_postal'; end if;
    if code is null and (c->>'test_mode')::boolean and not (coalesce(c->'test_to','[]') ? m.to_addr) then code := 'test_mode'; end if;
    if code is not null then update public.sales_messages set status = 'held', error = code where id = m.id; update public.sales_targets set status = 'skipped', why = code where id = m.target; continue; end if;
    if m.channel = 'sms' and (h < 8 or h >= 20) then update public.sales_messages set send_at = public.sales_la_at(case when h >= 20 then 1 else 0 end, 8) where id = m.id; continue; end if;
    cap := (c->>case when m.channel = 'sms' then 'text_day_max' else 'email_day_max' end)::int;
    select count(*) into used from public.sales_messages where channel = m.channel and dir = 'out' and claimed_at >= public.sales_la_at(0,0);
    if used >= cap then update public.sales_messages set send_at = public.sales_la_at(1, 9) where id = m.id; continue; end if;
    update public.sales_messages set status = 'sending', claimed_at = clock_timestamp() where id = m.id;
    select name, email into p from public.people where id = coalesce(m."by", l.owner);
    done := done || jsonb_build_object('id', m.id, 'channel', m.channel, 'to', m.to_addr, 'subject', m.subject, 'body', m.body, 'token', m.token, 'bulk', m.kind = 'campaign', 'by_name', p.name, 'by_email', p.email); n := n + 1;
  end loop;
  return jsonb_build_object('messages', done, 'from_name', c->>'from_name', 'reply_to', c->>'reply_to', 'postal', c->>'postal');
end $$;
create function public.sales_finish_message(p_id uuid, p_state text, p_provider text, p_error text) returns void language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages; s jsonb; k int;
begin
  if p_state not in ('sent','failed','uncertain') then raise exception 'bad state'; end if;
  update public.sales_messages set status = p_state, provider_id = p_provider, error = left(p_error,300), sent_at = case when p_state = 'sent' then now() end where id = p_id and status = 'sending' returning * into m;
  if not found then return; end if;
  if p_state = 'sent' then perform public.sales_touch(m.lead); end if;
  if m.target is not null then
    select c.steps, t.step into s, k from public.sales_targets t join public.sales_campaigns c on c.id = t.campaign where t.id = m.target;
    update public.sales_targets set at = now(), step = k + 1, why = case when p_state <> 'sent' then p_state end, status = case when status <> 'sending' then status when p_state = 'sent' and jsonb_array_length(s) > k then 'queued' else 'done' end,
      next_at = case when p_state = 'sent' and jsonb_array_length(s) > k then now() + make_interval(days => greatest(1, coalesce((s->k->>'days')::int, 3))) else next_at end where id = m.target;
  end if;
end $$;
create function public.sales_delivery(p_provider text, p_status text, p_error text) returns void language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages;
begin
  select * into m from public.sales_messages where provider_id = p_provider for update;
  if not found then return; end if;
  if p_status = 'delivered' then update public.sales_messages set status = 'delivered' where id = m.id and status in ('sent','sending','uncertain');
  elsif p_status in ('failed','undelivered','bounced') then update public.sales_messages set status = 'failed', error = left(coalesce(p_error, p_status),300) where id = m.id and status <> 'delivered'; end if;
  if p_error = '21610' then perform public.sales_do_block(m.to_addr, 'sms', 'stop', m.lead);
  elsif p_status = 'bounced' then perform public.sales_do_block(m.to_addr, 'email', 'bounced', m.lead);
  elsif p_status = 'complained' then perform public.sales_do_block(m.to_addr, 'email', 'complaint', m.lead); end if;
end $$;
create function public.sales_unsubscribe(p_token uuid) returns boolean language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages;
begin
  select * into m from public.sales_messages where token = p_token and channel = 'email' and dir = 'out';
  if not found then return false; end if;
  perform public.sales_do_block(m.to_addr, 'email', 'unsubscribed', m.lead);
  perform public.sales_log(m.lead, 'block', 'Unsubscribed from email');
  return true;
end $$;

/* ---------- 7. Things coming in ---------- */
create function public.sales_inbound(p_from text, p_to text, p_body text, p_sid text, p_keyword text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare a text := public.sales_e164(p_from); l uuid; k text := p_keyword; c jsonb := public.sales_cfg(); o text; fresh boolean := false; i uuid;
begin
  if a is null or exists (select 1 from public.sales_messages where provider_id = p_sid) then return '{"ok":true,"dup":true}'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sales-in-' || a, 0));
  select id into l from public.sales_leads where phone_e164 = a order by (stage in ('Won','Closed')), last_at desc nulls last, created_at desc limit 1;
  if l is null then
    if k in ('STOP','HELP') then if k = 'STOP' then perform public.sales_do_block(a, 'sms', 'stop', null); end if; return jsonb_build_object('ok', true, 'keyword', k); end if;
    insert into public.sales_leads(company, phone, source, notes) values ('Text from ' || p_from, p_from, 'text', 'Texted us first. Add the business name.') returning id into l; fresh := true;
    o := public.sales_pick_owner(null); if o is not null then perform public.sales_set_owner(l, o, public.sales_until((c->>'owner_days')::int), (c->>'owner_days')::int, 'new text'); end if;
  end if;
  insert into public.sales_messages(lead, channel, dir, status, from_addr, to_addr, body, provider_id, ai) values (l, 'sms', 'in', 'received', a, p_to, left(coalesce(p_body,''),4000), p_sid, case when k is null and (c->>'ai_on')::boolean then 'todo' end) returning id into i;
  update public.sales_messages set status = 'replaced' where lead = l and status = 'draft' and channel = 'sms';
  update public.sales_targets set status = 'replied', at = now() where lead = l and status in ('queued','sending') and exists (select 1 from public.sales_campaigns x where x.id = campaign and x.kind <> 'dial');
  update public.sales_messages set status = 'cancelled', error = 'replied' where lead = l and status = 'queued' and kind = 'campaign';
  if k = 'STOP' then perform public.sales_do_block(a, 'sms', 'stop', l); perform public.sales_log(l, 'block', 'Texted STOP');
  elsif k = 'START' then delete from public.sales_blocks where address = a and channel = 'sms' and reason = 'stop';
    insert into public.sales_consents(lead, channel, purpose, address, source, evidence) values (l, 'sms', 'inquiry', a, 'text', 'Texted START to our number');
  elsif k is null and not public.sales_blocked(a, 'sms') and not exists (select 1 from public.sales_consents where lead = l and channel = 'sms' and address = a and revoked_at is null) then
    insert into public.sales_consents(lead, channel, purpose, address, source, evidence) values (l, 'sms', 'inquiry', a, 'text', 'They texted our number first'); end if;
  update public.sales_leads set last_at = now() where id = l;
  return jsonb_build_object('ok', true, 'lead', l, 'message', i, 'keyword', k, 'new', fresh);
end $$;
create function public.sales_intake(p jsonb, p_key text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c jsonb := public.sales_cfg(); h text := left(coalesce(p->>'hash',''),128); st text; sub uuid;
begin
  if coalesce(c->>'form_key','') = '' or c->>'form_key' is distinct from p_key then return '{"ok":false,"code":"bad_key"}'; end if;
  if not (c->>'web_on')::boolean then return '{"ok":false,"code":"off"}'; end if;
  if length(h) < 16 then return '{"ok":false,"code":"bad_form"}'; end if;
  st := case when (p->>'test')::boolean then 'test' when (p->>'spam')::boolean then 'spam' else 'lead' end;
  insert into public.sales_submissions(form, hash, data, status, why) values (left(coalesce(p->>'form','form'),20), h, p - 'hash', st, left(p->>'spam_why',200)) on conflict (hash) do nothing returning id into sub;
  if sub is null then return '{"ok":true,"dup":true}'; end if;
  if st <> 'lead' then return jsonb_build_object('ok', true, 'status', st); end if;
  return public.sales_from_form(sub);
end $$;
create function public.sales_from_form(p_sub uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.sales_submissions; p jsonb; c jsonb := public.sales_cfg(); l uuid; ph text; em text; o text; txt text; nm text; fresh boolean := false; res boolean; ev text;
begin
  select * into s from public.sales_submissions where id = p_sub for update;
  if not found or s.lead is not null then return '{"ok":false}'; end if;
  p := s.data; ph := public.sales_e164(p->>'phone'); em := nullif(lower(btrim(p->>'email')),''); nm := left(coalesce(nullif(btrim(p->>'name'),''),'Website visitor'),160);
  res := coalesce(p->>'property','') ~* '\m(home|house|residential|condo|townhouse)\M'; ev := left(coalesce(p->>'consent',''),1500); txt := left(coalesce(p->>'text',''),6000);
  perform pg_advisory_xact_lock(hashtextextended('sales-form-' || coalesce(ph, em, nm), 0));
  select id into l from public.sales_leads where (ph is not null and phone_e164 = ph) or (em is not null and email_key = em) order by (stage in ('Won','Closed')), created_at desc limit 1;
  if l is null then
    insert into public.sales_leads(company, contact, phone, email, address, source, btype, commercial, notes) values (left(coalesce(nullif(btrim(p->>'company'),''), nm),160), nm, left(coalesce(p->>'phone',''),60), left(coalesce(em,''),254), left(coalesce(p->>'address',''),300), 'website', left(coalesce(p->>'property',''),80), not res, '') returning id into l; fresh := true;
  end if;
  if (p->>'urgent')::boolean then update public.sales_leads set follow_up = (now() at time zone 'America/Los_Angeles')::date where id = l; end if;
  if not exists (select 1 from public.sales_leads x where x.id = l and public.sales_live(x)) then
    o := public.sales_pick_owner(p->>'address'); if o is not null then perform public.sales_set_owner(l, o, public.sales_until((c->>'owner_days')::int), (c->>'owner_days')::int, 'website form'); end if; end if;
  insert into public.sales_messages(lead, channel, dir, status, from_addr, subject, body, created_at, ai) values (l, 'form', 'in', 'received', coalesce(em, ph), case when s.form = 'quote' then 'Quote request' else 'Contact form' end || case when (p->>'urgent')::boolean then ' (no heat or cooling)' else '' end, txt, s.received_at, case when (c->>'ai_on')::boolean then 'todo' end);
  if ev <> '' then
    if ph is not null and s.form = 'quote' then insert into public.sales_consents(lead, channel, purpose, address, source, evidence) values (l, 'sms', 'inquiry', ph, 'website', ev), (l, 'call', 'inquiry', ph, 'website', ev); end if;
    if em is not null then insert into public.sales_consents(lead, channel, purpose, address, source, evidence) values (l, 'email', 'inquiry', em, 'website', ev); end if;
  end if;
  update public.sales_submissions set lead = l, status = 'lead' where id = p_sub;
  update public.sales_leads set last_at = now() where id = l;
  return jsonb_build_object('ok', true, 'status', 'lead', 'lead', l, 'new', fresh);
end $$;
create function public.sales_form_act(p_id uuid, p_act text) returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  if public.sales_level() is distinct from 'manager' then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_act = 'lead' then return public.sales_from_form(p_id); end if;
  update public.sales_submissions set status = 'ignored' where id = p_id and lead is null; return '{"ok":true}';
end $$;

/* ---------- 8. AI drafts ---------- */
create function public.sales_ai_claim(p_limit int default 3) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c jsonb := public.sales_cfg(); o jsonb := '[]'; m public.sales_messages; w text;
begin
  if not (c->>'ai_on')::boolean then return '[]'; end if;
  update public.sales_messages set ai = 'todo' where ai = 'working' and claimed_at < now() - interval '5 minutes';
  for m in select * from public.sales_messages x where x.ai = 'todo' and x.dir = 'in' order by x.created_at for update skip locked limit p_limit loop
    if exists (select 1 from public.sales_messages z where z.lead = m.lead and z.dir = 'in' and z.created_at > m.created_at) then update public.sales_messages set ai = 'skipped' where id = m.id; continue; end if;
    update public.sales_messages set ai = 'working', claimed_at = now() where id = m.id;
    o := o || public.sales_ai_facts(m.lead, m.id);
  end loop;
  return o;
end $$;
create function public.sales_ai_facts(p_lead uuid, p_msg uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('message', p_msg, 'lead', l.id, 'company', l.company, 'contact', l.contact, 'btype', l.btype, 'stage', l.stage, 'channel', case when m.channel = 'sms' then 'sms' when public.sales_check(l,'sms',false) is null and (public.sales_cfg()->>'text_on')::boolean then 'sms' else 'email' end,
    'about', public.sales_cfg()->>'ai_about', 'model', public.sales_cfg()->>'ai_model', 'owner', coalesce((select name from public.people where id = l.owner), ''),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('dir', h.dir, 'body', left(h.body,1500)) order by h.created_at), '[]') from (select * from public.sales_messages where lead = l.id and status in ('received','sent','delivered','outside','uncertain') order by created_at desc limit 12) h),
    'agent', (select jsonb_build_object('days', a.days, 'start_h', a.start_h, 'end_h', a.end_h) from public.sales_agents a where a.person = l.owner),
    'busy', (select coalesce(jsonb_agg(jsonb_build_object('at', q.at, 'mins', q.mins)), '[]') from public.sales_appts q where q.who = l.owner and q.status = 'booked' and q.at > now()))
  from public.sales_leads l join public.sales_messages m on m.id = p_msg where l.id = p_lead $$;
-- Saves what the AI wrote. It is only queued to send when that kind of reply is set to Send by itself and every check passes.
create function public.sales_ai_save(p_msg uuid, p_class text, p_subject text, p_body text, p_flag text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare m public.sales_messages; l public.sales_leads; c jsonb := public.sales_cfg(); mode text; ch text; why text := nullif(p_flag,''); n int; h int := public.sales_la_hour(); i uuid;
begin
  select * into m from public.sales_messages where id = p_msg for update; if not found or m.ai is distinct from 'working' then return '{"ok":false}'; end if;
  if length(btrim(coalesce(p_body,''))) = 0 then update public.sales_messages set ai = 'none' where id = p_msg; return '{"ok":true,"mode":"none"}'; end if;
  select * into l from public.sales_leads where id = m.lead;
  mode := coalesce(c->'ai'->>p_class, 'draft');
  if mode = 'off' then update public.sales_messages set ai = 'none' where id = p_msg; return '{"ok":true,"mode":"off"}'; end if;
  ch := case when m.channel = 'sms' then 'sms' when public.sales_check(l,'sms',false) is null and (c->>'text_on')::boolean then 'sms' else 'email' end;
  if public.sales_addr(l, ch) is null or public.sales_blocked(public.sales_addr(l, ch), ch) then update public.sales_messages set ai = 'none' where id = p_msg; return '{"ok":true,"mode":"blocked"}'; end if;
  if mode = 'auto' then
    select count(*) into n from public.sales_messages where lead = l.id and kind = 'ai' and dir = 'out' and status in ('queued','sending','sent','delivered') and created_at > now() - interval '1 day';
    if why is null then why := case when p_class not in ('info','followup','booking') then 'needs a person' when public.sales_check(l, ch, false) is not null then public.sales_check(l, ch, false) when h < 8 or h >= 20 then 'outside hours' when n >= 3 then 'three automatic replies today' end; end if;
    if why is null and (c->>case when ch = 'sms' then 'text_on' else 'email_on' end)::boolean then
      i := public.sales_new_out(l, ch, p_subject, p_body, null, 'ai', l.owner, null, null); update public.sales_messages set ai = 'done' where id = p_msg; update public.sales_messages set class = p_class where id = i;
      return jsonb_build_object('ok', true, 'mode', 'auto', 'id', i); end if;
  end if;
  update public.sales_messages set status = 'replaced' where lead = l.id and status = 'draft';
  insert into public.sales_messages(lead, channel, dir, status, kind, to_addr, subject, body, class, why) values (l.id, ch, 'out', 'draft', 'ai', public.sales_addr(l, ch), left(coalesce(p_subject,''),200), p_body, p_class, why) returning id into i;
  update public.sales_messages set ai = 'done' where id = p_msg;
  return jsonb_build_object('ok', true, 'mode', 'draft', 'id', i);
end $$;
create function public.sales_ai_ask(p_lead uuid) returns boolean language plpgsql security definer set search_path to '' as $$
declare i uuid;
begin
  if not public.sales_own(p_lead) then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (public.sales_cfg()->>'ai_on')::boolean then return false; end if;
  select id into i from public.sales_messages where lead = p_lead and dir = 'in' order by created_at desc limit 1; if i is null then return false; end if;
  update public.sales_messages set ai = 'todo' where id = i and ai is distinct from 'working'; return true;
end $$;
create function public.sales_ai_release(p_msg uuid) returns void language sql security definer set search_path to '' as $$ update public.sales_messages set ai = 'failed' where id = p_msg and ai = 'working' $$;

/* ---------- 9. Campaigns and the power dialer ---------- */
create function public.sales_camp_can(p uuid, p_edit boolean default false) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select public.sales_level() = 'manager' or (public.sales_level() = 'agent' and c.kind = 'dial' and c.by = public.my_pid()) from public.sales_campaigns c where c.id = p), false) $$;
create function public.sales_campaign_save(p jsonb) returns uuid language plpgsql security definer set search_path to '' as $$
declare i uuid := (p->>'id')::uuid; lvl text := public.sales_level(); k text := p->>'kind'; s jsonb := coalesce(p->'steps','[]');
begin
  if lvl is null or (lvl = 'agent' and k <> 'dial') then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(s) <> 'array' or jsonb_array_length(s) > 6 then raise exception 'too many follow-ups'; end if;
  if k <> 'dial' and length(btrim(coalesce(p->>'body',''))) = 0 then raise exception 'write the message first'; end if;
  if i is null then insert into public.sales_campaigns(name, kind, by) values (p->>'name', k, public.my_pid()) returning id into i;
  elsif not public.sales_camp_can(i) or exists (select 1 from public.sales_campaigns where id = i and status in ('running','done')) then raise exception 'pause it first' using errcode = '42501'; end if;
  update public.sales_campaigns set name = p->>'name', subject = coalesce(p->>'subject',''), body = coalesce(p->>'body',''), steps = s, win_start = coalesce((p->>'win_start')::int,9), win_end = coalesce((p->>'win_end')::int,17), weekends = coalesce((p->>'weekends')::boolean,false), per_hour = coalesce((p->>'per_hour')::int,30) where id = i;
  return i;
end $$;
create function public.sales_campaign_fill(p_campaign uuid, p_leads uuid[]) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c public.sales_campaigns; x uuid; l public.sales_leads; why text; ok int := 0; skip jsonb := '{}'; ins int;
begin
  if not public.sales_camp_can(p_campaign) or cardinality(p_leads) > 2000 then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.sales_campaigns where id = p_campaign;
  foreach x in array p_leads loop
    if not public.sales_can(x) then continue; end if;
    select * into l from public.sales_leads where id = x;
    why := case when c.kind = 'dial' then case when l.phone_e164 is null then 'no_phone' when public.sales_blocked(l.phone_e164,'call') then 'blocked' when public.sales_level() = 'agent' and not public.sales_own(x) then 'not_yours' end else public.sales_check(l, case c.kind when 'text' then 'sms' else 'email' end, true) end;
    if why is null and exists (select 1 from public.sales_targets t join public.sales_leads z on z.id = t.lead where t.campaign = p_campaign and t.lead <> x and t.status in ('queued','sending','done') and case when c.kind = 'email' then z.email_key = l.email_key else z.phone_e164 = l.phone_e164 end) then why := 'same_contact'; end if;
    if why is null then
      insert into public.sales_targets(campaign, lead) values (p_campaign, x) on conflict (campaign, lead) do update set status = 'queued', why = null, next_at = now() where public.sales_targets.status = 'skipped';
      get diagnostics ins = row_count; ok := ok + ins;
    else skip := skip || jsonb_build_object(why, coalesce((skip->>why)::int,0) + 1); end if;
  end loop;
  return jsonb_build_object('ok', true, 'added', ok, 'skipped', skip);
end $$;
create function public.sales_campaign_status(p_campaign uuid, p_status text) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c public.sales_campaigns; g jsonb := public.sales_cfg();
begin
  if not public.sales_camp_can(p_campaign) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.sales_campaigns where id = p_campaign for update;
  if p_status = 'delete' then if c.status = 'running' then return '{"ok":false,"code":"pause_first"}'; end if; update public.sales_messages set status = 'cancelled' where campaign = p_campaign and status = 'queued'; delete from public.sales_campaigns where id = p_campaign; return '{"ok":true}'; end if;
  if p_status = 'running' then
    if not exists (select 1 from public.sales_targets where campaign = p_campaign and status = 'queued') then return '{"ok":false,"code":"nobody"}'; end if;
    if c.kind <> 'dial' and not (g->>case c.kind when 'text' then 'text_on' else 'email_on' end)::boolean then return '{"ok":false,"code":"channel_off"}'; end if;
    if c.kind = 'email' and btrim(g->>'postal') = '' then return '{"ok":false,"code":"no_postal"}'; end if;
    if c.kind = 'email' and btrim(c.subject) = '' then return '{"ok":false,"code":"no_subject"}'; end if;
  elsif p_status not in ('paused','done') then raise exception 'bad status'; end if;
  update public.sales_campaigns set status = p_status, started_at = coalesce(started_at, case when p_status = 'running' then now() end) where id = p_campaign;
  return '{"ok":true}';
end $$;
create function public.sales_campaign_tick(p_holiday boolean) returns int language plpgsql security definer set search_path to '' as $$
declare c public.sales_campaigns; t public.sales_targets; l public.sales_leads; g jsonb := public.sales_cfg(); h int := public.sales_la_hour(); d int := extract(isodow from now() at time zone 'America/Los_Angeles')::int; room int; n int := 0; ch text; code text; sj text; bd text;
begin
  for c in select * from public.sales_campaigns where status = 'running' and kind <> 'dial' for update skip locked loop
    if not exists (select 1 from public.sales_targets where campaign = c.id and status in ('queued','sending')) then update public.sales_campaigns set status = 'done' where id = c.id; continue; end if;
    if h < c.win_start or h >= c.win_end or p_holiday or (d > 5 and not c.weekends) or not (g->>case c.kind when 'text' then 'text_on' else 'email_on' end)::boolean then continue; end if;
    select c.per_hour - count(*) into room from public.sales_messages where campaign = c.id and created_at > now() - interval '1 hour';
    ch := case c.kind when 'text' then 'sms' else 'email' end;
    for t in select * from public.sales_targets where campaign = c.id and status = 'queued' and next_at <= now() order by next_at, created_at for update skip locked limit greatest(room,0) loop
      select * into l from public.sales_leads where id = t.lead;
      code := public.sales_check(l, ch, true); if code is null and l.stage in ('Won','Closed') then code := 'stage'; end if;
      if code is not null then update public.sales_targets set status = 'skipped', why = code where id = t.id; continue; end if;
      if t.step = 0 then sj := c.subject; bd := c.body; else sj := coalesce(nullif(c.steps->(t.step-1)->>'subject',''), c.subject); bd := c.steps->(t.step-1)->>'body'; end if;
      if coalesce(btrim(bd),'') = '' then update public.sales_targets set status = 'done' where id = t.id; continue; end if;
      perform public.sales_new_out(l, ch, public.sales_fill(sj,l,coalesce(l.owner,c."by")), public.sales_fill(bd,l,coalesce(l.owner,c."by")), null, 'campaign', coalesce(l.owner,c."by"), c.id, t.id);
      update public.sales_targets set status = 'sending' where id = t.id; n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
create function public.sales_next_dial(p_campaign uuid) returns jsonb language plpgsql security definer set search_path to '' as $$
declare c public.sales_campaigns; t public.sales_targets; l public.sales_leads; g jsonb := public.sales_cfg(); h int := public.sales_la_hour(); me text := public.my_pid(); lft int; nx timestamptz;
begin
  if public.sales_level() is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into c from public.sales_campaigns where id = p_campaign and kind = 'dial';
  if not found or c.status <> 'running' then return '{"done":true,"why":"not_running"}'; end if;
  if h < (g->>'dial_start')::int or h >= (g->>'dial_end')::int then return jsonb_build_object('done', true, 'why', 'hours', 'start', g->'dial_start', 'end', g->'dial_end'); end if;
  loop
    -- One person at a time: a lead someone is calling is theirs for 20 minutes, and comes back to them after a refresh.
    select x.* into t from public.sales_targets x where x.campaign = p_campaign and x.status = 'queued' and (x.locked_by = me and x.locked_until > now() or (x.next_at <= now() and coalesce(x.locked_until, now()) <= now()))
      and (public.sales_level() = 'manager' or public.sales_can(x.lead)) order by (x.locked_by = me and x.locked_until > now()) desc nulls last, x.tries, x.next_at, x.created_at limit 1 for update skip locked;
    if not found then
      select count(*), min(next_at) into lft, nx from public.sales_targets where campaign = p_campaign and status = 'queued';
      return jsonb_build_object('done', true, 'why', case when lft > 0 then 'later' else 'finished' end, 'left', lft, 'next', nx); end if;
    select * into l from public.sales_leads where id = t.lead;
    if l.phone_e164 is null or public.sales_blocked(l.phone_e164,'call') or l.stage in ('Won','Closed') then update public.sales_targets set status = 'skipped', why = case when l.phone_e164 is null then 'no_phone' when l.stage in ('Won','Closed') then 'stage' else 'blocked' end where id = t.id; continue; end if;
    update public.sales_targets set locked_by = me, locked_until = now() + interval '20 minutes' where id = t.id;
    select count(*) into lft from public.sales_targets where campaign = p_campaign and status = 'queued';
    return jsonb_build_object('target', t.id, 'lead', l.id, 'tries', t.tries, 'left', lft);
  end loop;
end $$;
create function public.sales_log_call(p_lead uuid, p_outcome text, p_note text, p_callback timestamptz default null, p_seconds int default null, p_target uuid default null, p_call uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads; t public.sales_targets; g jsonb := public.sales_cfg(); again boolean;
begin
  if p_outcome not in ('no_answer','voicemail','talked','interested','not_interested','wrong_number','callback','do_not_call','skip') then raise exception 'bad outcome'; end if;
  if p_target is not null then select * into t from public.sales_targets where id = p_target and lead = p_lead for update; if not found or t.status <> 'queued' then return '{"ok":false,"code":"already"}'; end if; end if;
  if not public.sales_own(p_lead) and not (p_target is not null and t.locked_by = public.my_pid() and public.sales_can(p_lead)) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_outcome = 'callback' and (p_callback is null or p_callback <= now()) then return '{"ok":false,"code":"when"}'; end if;
  if p_outcome = 'skip' then update public.sales_targets set locked_by = null, locked_until = null, next_at = now() + interval '1 hour' where id = p_target; return '{"ok":true}'; end if;
  select * into l from public.sales_leads where id = p_lead for update;
  update public.sales_calls set outcome = p_outcome, note = left(coalesce(p_note,''),2000), target = p_target where id = p_call and lead = p_lead and by = public.my_pid();
  if not found then insert into public.sales_calls(lead, by, outcome, note, seconds, target) values (p_lead, public.my_pid(), p_outcome, left(coalesce(p_note,''),2000), least(greatest(p_seconds,0),36000), p_target); end if;
  perform public.sales_touch(p_lead);
  if p_outcome = 'callback' then update public.sales_leads set follow_up = (p_callback at time zone 'America/Los_Angeles')::date where id = p_lead; end if;
  if p_outcome in ('do_not_call','wrong_number') then perform public.sales_do_block(l.phone_e164,'call',case p_outcome when 'do_not_call' then 'asked us not to call' else 'wrong number' end,p_lead); perform public.sales_do_block(l.phone_e164,'sms',case p_outcome when 'do_not_call' then 'asked us not to call' else 'wrong number' end,p_lead); end if;
  if p_target is not null then
    again := p_outcome = 'callback' or (p_outcome in ('no_answer','voicemail') and t.tries + 1 < (g->>'dial_tries')::int);
    update public.sales_targets set status = case when again then 'queued' else 'done' end, tries = tries + 1, outcome = p_outcome, at = now(), locked_by = null, locked_until = null, next_at = case when p_outcome = 'callback' then p_callback when again then now() + interval '20 hours' else next_at end where id = p_target;
  end if;
  return '{"ok":true}';
end $$;
create function public.sales_call_start(p_lead uuid, p_target uuid default null) returns jsonb language plpgsql security definer set search_path to '' as $$
declare l public.sales_leads; i uuid;
begin
  if not public.sales_can(p_lead) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into l from public.sales_leads where id = p_lead;
  if not (public.sales_cfg()->>'call_on')::boolean then return '{"ok":false,"code":"channel_off"}'; end if;
  if l.phone_e164 is null then return '{"ok":false,"code":"no_phone"}'; end if;
  if public.sales_blocked(l.phone_e164,'call') then return '{"ok":false,"code":"blocked"}'; end if;
  insert into public.sales_calls(lead, by, mode, target) values (p_lead, public.my_pid(), 'browser', p_target) returning id into i;
  return jsonb_build_object('ok', true, 'call', i);
end $$;
-- The phone service asks where a browser call goes. It only ever gets a number from a call this person just started.
create function public.sales_call_to(p_call uuid, p_person text, p_provider text) returns text language plpgsql security definer set search_path to '' as $$
declare n text; g jsonb := public.sales_cfg();
begin
  select l.phone_e164 into n from public.sales_calls c join public.sales_leads l on l.id = c.lead where c.id = p_call and c.by = p_person and c.mode = 'browser' and c.provider_id is null and c.at > now() - interval '2 minutes' for update of c;
  if n is null or public.sales_blocked(n,'call') or not (g->>'call_on')::boolean or ((g->>'test_mode')::boolean and not (coalesce(g->'test_to','[]') ? n)) then return null; end if;
  update public.sales_calls set provider_id = p_provider where id = p_call; return n;
end $$;
create function public.sales_call_done(p_provider text, p_seconds int) returns void language sql security definer set search_path to '' as $$ update public.sales_calls set seconds = p_seconds where provider_id = p_provider $$;
create function public.sales_call_in(p_from text, p_provider text) returns void language plpgsql security definer set search_path to '' as $$
declare l uuid; begin select id into l from public.sales_leads where phone_e164 = public.sales_e164(p_from) order by last_at desc nulls last limit 1;
  if l is not null then insert into public.sales_calls(lead, dir, provider_id, outcome) values (l,'in',p_provider,'called us') on conflict (provider_id) do nothing; update public.sales_leads set last_at = now() where id = l; end if; end $$;

/* ---------- 10. Door knocking ---------- */
create function public.sales_route_can(p uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select public.sales_level() = 'manager' or (public.sales_level() = 'agent' and (r.by = public.my_pid() or public.my_pid() = any (r.people))) from public.sales_routes r where r.id = p), false) $$;
create function public.sales_route_save(p jsonb) returns uuid language plpgsql security definer set search_path to '' as $$
declare i uuid := (p->>'id')::uuid; lvl text := public.sales_level(); ppl text[] := array(select jsonb_array_elements_text(p->'people')); st uuid[] := array(select (jsonb_array_elements_text(p->'stops'))::uuid); x uuid; n int := 0;
begin
  if lvl is null or cardinality(st) not between 1 and 60 then raise exception 'pick 1 to 60 stops'; end if;
  if exists (select 1 from unnest(ppl) q where not public.sales_is_seller(q)) or (lvl = 'agent' and not public.my_pid() = any (ppl)) then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach x in array st loop
    if not public.sales_can(x) or (lvl = 'agent' and not public.sales_own(x) and exists (select 1 from public.sales_leads z where z.id = x and public.sales_live(z))) then raise exception 'not allowed' using errcode = '42501'; end if;
    if exists (select 1 from public.sales_leads z where z.id = x and (not z.commercial or z.no_door)) then raise exception 'not a door knocking stop'; end if;
  end loop;
  if i is null then insert into public.sales_routes(name, day, people, by) values (p->>'name', (p->>'day')::date, ppl, public.my_pid()) returning id into i;
  elsif not public.sales_route_can(i) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.sales_routes set name = p->>'name', day = (p->>'day')::date, people = ppl, start_place = left(coalesce(p->>'start_place',''),300), start_lat = (p->>'start_lat')::float8, start_lng = (p->>'start_lng')::float8, round_trip = coalesce((p->>'round_trip')::boolean,false), miles = (p->>'miles')::numeric where id = i;
  delete from public.sales_stops where route = i and not (lead = any (st)) and status = 'todo';
  foreach x in array st loop n := n + 1; insert into public.sales_stops(route, lead, pos) values (i, x, n) on conflict (route, lead) do update set pos = excluded.pos; end loop;
  return i;
end $$;
create function public.sales_route_act(p_route uuid, p_act text) returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.sales_route_can(p_route) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_act = 'delete' then if public.sales_level() <> 'manager' and not exists (select 1 from public.sales_routes where id = p_route and by = public.my_pid()) then raise exception 'not allowed' using errcode = '42501'; end if; delete from public.sales_routes where id = p_route;
  elsif p_act in ('done','planned') then update public.sales_routes set status = p_act where id = p_route; end if;
end $$;
create function public.sales_stop_skip(p_stop uuid, p_on boolean) returns void language plpgsql security definer set search_path to '' as $$
begin if not public.sales_route_can((select route from public.sales_stops where id = p_stop)) then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.sales_stops set status = case when p_on then 'skipped' else 'todo' end, at = now() where id = p_stop and status <> 'done'; end $$;
create function public.sales_visit(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare i uuid := (p->>'lead')::uuid; s uuid := (p->>'stop')::uuid; o text := p->>'outcome'; f date := (p->>'follow_up')::date; u date := (p->>'contract_until')::date; g jsonb := public.sales_cfg(); td date := (now() at time zone 'America/Los_Angeles')::date;
begin
  if o not in ('left_card','met_manager','wants_quote','has_contract','come_back','not_interested','closed','do_not_visit') then raise exception 'bad outcome'; end if;
  if not (public.sales_own(i) or (s is not null and public.sales_can(i) and exists (select 1 from public.sales_stops x where x.id = s and x.lead = i and public.sales_route_can(x.route)))) then raise exception 'not allowed' using errcode = '42501'; end if;
  if f is null and o = 'wants_quote' then f := td + 1; end if;
  if f is null and o = 'has_contract' and u is not null then f := greatest(td + 1, u - (g->>'contract_lead_days')::int); end if;
  insert into public.sales_visits(lead, stop, by, outcome, note, data) values (i, s, public.my_pid(), o, left(coalesce(p->>'note',''),2000), jsonb_strip_nulls(jsonb_build_object('contract_until', u, 'follow_up', f, 'ask_for', nullif(p->>'ask_for',''))));
  update public.sales_stops set status = 'done', at = now() where id = s and lead = i;
  perform public.sales_touch(i);
  update public.sales_leads set door_at = now(), door_out = o, no_door = no_door or o = 'do_not_visit', follow_up = coalesce(f, follow_up),
    ask_for = coalesce(nullif(left(btrim(p->>'ask_for'),160),''), ask_for), equipment = coalesce(nullif(left(btrim(p->>'equipment'),1000),''), equipment), hours = coalesce(nullif(left(btrim(p->>'hours'),160),''), hours),
    phone = case when phone = '' then left(coalesce(p->>'phone',''),60) else phone end, email = case when email = '' then left(coalesce(p->>'email',''),254) else email end,
    contract = case when o = 'has_contract' then 'has' else contract end, contract_until = coalesce(u, contract_until), contract_with = coalesce(nullif(left(btrim(p->>'contract_with'),160),''), contract_with),
    stage = case when o = 'wants_quote' and stage in ('New','Contacted') then 'Visual assessment' when o = 'closed' then 'Closed' else stage end where id = i;
  if s is not null then update public.sales_routes r set status = 'done' where r.id = (select route from public.sales_stops where id = s) and not exists (select 1 from public.sales_stops x where x.route = r.id and x.status = 'todo'); end if;
  return jsonb_build_object('ok', true, 'follow_up', f);
end $$;
create function public.sales_set_geo(p_lead uuid, p_addr text, p_lat double precision, p_lng double precision) returns void language plpgsql security definer set search_path to '' as $$
begin if not public.sales_can(p_lead) or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.sales_leads set lat = p_lat, lng = p_lng, geo_addr = left(p_addr,300) where id = p_lead and address = p_addr; end $$;

/* ---------- 11. Appointments, notes, templates, settings, team ---------- */
create function public.sales_appt_save(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare i uuid := (p->>'id')::uuid; l uuid := (p->>'lead')::uuid; w text := coalesce(p->>'who', public.my_pid()); a timestamptz := (p->>'at')::timestamptz; m int := coalesce((p->>'mins')::int,60); clash record;
begin
  if i is not null then select lead into l from public.sales_appts where id = i; end if;
  if not public.sales_own(l) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p->>'act' in ('done','cancelled') then update public.sales_appts set status = p->>'act' where id = i; perform public.sales_log(l,'appt',p->>'act'); return '{"ok":true}'; end if;
  if not public.sales_is_seller(w) or a <= now() then return '{"ok":false,"code":"when"}'; end if;
  select q.at into clash from public.sales_appts q where q.who = w and q.status = 'booked' and q.id is distinct from i and tstzrange(q.at, q.at + make_interval(mins => q.mins)) && tstzrange(a, a + make_interval(mins => m)) limit 1;
  if found and not coalesce((p->>'anyway')::boolean,false) then return jsonb_build_object('ok', false, 'code', 'clash', 'at', clash.at); end if;
  if i is null then insert into public.sales_appts(lead, who, at, mins, kind, note, by) values (l, w, a, m, coalesce(p->>'kind','visit'), left(coalesce(p->>'note',''),1000), public.my_pid()); else update public.sales_appts set who = w, at = a, mins = m, kind = coalesce(p->>'kind',kind), note = left(coalesce(p->>'note',''),1000), status = 'booked' where id = i; end if;
  perform public.sales_log(l,'appt','booked',jsonb_build_object('at',a,'who',w)); return '{"ok":true}';
end $$;
create function public.sales_note(p_lead uuid, p_note text) returns void language plpgsql security definer set search_path to '' as $$
begin if not public.sales_own(p_lead) or length(btrim(coalesce(p_note,''))) = 0 then raise exception 'not allowed' using errcode = '42501'; end if; perform public.sales_log(p_lead,'note',btrim(p_note)); end $$;
create function public.sales_link_site(p_lead uuid, p_site text) returns void language plpgsql security definer set search_path to '' as $$
begin if public.sales_level() is distinct from 'manager' or (p_site is not null and not exists (select 1 from public.locs where id = p_site)) then raise exception 'not allowed' using errcode = '42501'; end if; update public.sales_leads set site = p_site where id = p_lead; end $$;
create function public.sales_remove(p_leads uuid[]) returns int language plpgsql security definer set search_path to '' as $$
declare n int; begin if public.sales_level() is distinct from 'manager' then raise exception 'not allowed' using errcode = '42501'; end if; delete from public.sales_leads where id = any (p_leads); get diagnostics n = row_count; return n; end $$;
create function public.sales_template_save(p jsonb) returns uuid language plpgsql security definer set search_path to '' as $$
declare i uuid := (p->>'id')::uuid;
begin
  if public.sales_level() is distinct from 'manager' then raise exception 'not allowed' using errcode = '42501'; end if;
  if (p->>'delete')::boolean then delete from public.sales_templates where id = i; return i; end if;
  if i is null then insert into public.sales_templates(kind,name,subject,body,by) values (p->>'kind',p->>'name',coalesce(p->>'subject',''),p->>'body',public.my_pid()) returning id into i; else update public.sales_templates set name = p->>'name', subject = coalesce(p->>'subject',''), body = p->>'body', updated_at = now() where id = i; end if; return i;
end $$;
create function public.sales_set_cfg(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare k text; def jsonb := public.sales_cfg(); v jsonb; bad text;
begin
  if public.sales_level() is distinct from 'manager' then raise exception 'not allowed' using errcode = '42501'; end if;
  for k, v in select * from jsonb_each(p) loop
    if not (def ? k) or k = 'form_key' then raise exception 'unknown setting %', k; end if;
    bad := case when jsonb_typeof(v) <> jsonb_typeof(def->k) then k when k in ('owner_days','claim_max','text_day_max','email_day_max','contract_lead_days') and (v::text::numeric < 0 or v::text::numeric > 3650) then k when k = 'dial_tries' and v::text::int not between 1 and 10 then k
      when k in ('dial_start','dial_end') and v::text::int not between 8 and 20 then k when k = 'ai_model' and v#>>'{}' not in ('claude-opus-5-6','claude-sonnet-5-6','claude-haiku-5-5') then k when k = 'web_owner' and v#>>'{}' not in ('open','rotate') and not public.sales_is_seller(v#>>'{}') then k
      when k = 'ai' and exists (select 1 from jsonb_each_text(v) e where e.key not in ('info','quote','booking','followup','other') or e.value not in ('off','draft','auto') or (e.value = 'auto' and e.key in ('quote','other'))) then k end;
    if bad is not null then raise exception 'check %', bad; end if;
  end loop;
  update public.sales_settings set data = data || p, updated_at = now(), updated_by = public.my_pid() where id = 1;
  return public.sales_cfg() - 'form_key';
end $$;
create function public.sales_set_agent(p_person text, p jsonb) returns void language plpgsql security definer set search_path to '' as $$
declare r text;
begin
  if public.sales_level() is distinct from 'manager' and not (public.sales_level() = 'agent' and p_person = public.my_pid() and p - 'start_place' - 'start_lat' - 'start_lng' - 'days' - 'start_h' - 'end_h' = '{}'::jsonb) then raise exception 'not allowed' using errcode = '42501'; end if;
  select role into r from public.people where id = p_person and active; if r is null or r = 'customer' then raise exception 'no such person'; end if;
  if p ? 'sales' and r not in ('super','admin','sales') then update public.people set perms = perms || jsonb_build_object('sales', (p->>'sales')::boolean) where id = p_person; if not (p->>'sales')::boolean then delete from public.sales_agents where person = p_person; return; end if; end if;
  insert into public.sales_agents(person) values (p_person) on conflict do nothing;
  update public.sales_agents set takes_leads = coalesce((p->>'takes_leads')::boolean,takes_leads), in_rotation = coalesce((p->>'in_rotation')::boolean,in_rotation), zips = case when p ? 'zips' then array(select distinct z from unnest(regexp_split_to_array(p->>'zips','[^0-9]+')) z where length(z) between 3 and 5) else zips end,
    days = case when p ? 'days' then array(select d::int from jsonb_array_elements_text(p->'days') d where d::int between 0 and 6) else days end, start_h = coalesce((p->>'start_h')::int,start_h), end_h = coalesce((p->>'end_h')::int,end_h),
    start_place = coalesce(p->>'start_place',start_place), start_lat = case when p ? 'start_place' then (p->>'start_lat')::float8 else start_lat end, start_lng = case when p ? 'start_place' then (p->>'start_lng')::float8 else start_lng end where person = p_person;
end $$;
-- Before adding a lead: is it here already, and who has it? Agents learn the owner's name and nothing else.
create function public.sales_dupes(p_company text, p_phone text, p_email text, p_skip uuid default null) returns jsonb language sql stable security definer set search_path to '' as $$
  select case when public.sales_level() is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', case when public.sales_can(l.id) then l.id end, 'company', l.company, 'owner', case when public.sales_live(l) then (select name from public.people where id = l.owner) end, 'until', case when public.sales_live(l) then l.owner_until end))
    from (select * from public.sales_leads z where z.id is distinct from p_skip and ((public.sales_e164(p_phone) is not null and z.phone_e164 = public.sales_e164(p_phone)) or (nullif(lower(btrim(p_email)),'') is not null and z.email_key = lower(btrim(p_email))) or (length(btrim(coalesce(p_company,''))) > 3 and lower(regexp_replace(z.company,'[^a-zA-Z0-9]','','g')) = lower(regexp_replace(p_company,'[^a-zA-Z0-9]','','g')))) limit 5) l), '[]') end $$;
create function public.sales_import(p_rows jsonb, p_to text, p_days int) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r jsonb; n int := 0; d int := 0; b int := 0; i uuid; ids uuid[] := '{}';
begin
  if public.sales_level() is distinct from 'manager' or jsonb_array_length(p_rows) > 1000 then raise exception 'not allowed' using errcode = '42501'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if length(btrim(coalesce(r->>'company',''))) = 0 then b := b + 1; continue; end if;
    if jsonb_array_length(public.sales_dupes(r->>'company', r->>'phone', r->>'email')) > 0 then d := d + 1; continue; end if;
    insert into public.sales_leads(company, contact, phone, email, address, notes, btype, ask_for, hours, equipment, source) values (left(btrim(r->>'company'),160), left(coalesce(r->>'contact',''),160), left(coalesce(r->>'phone',''),60), left(coalesce(r->>'email',''),254), left(coalesce(r->>'address',''),300), left(coalesce(r->>'notes',''),6000), left(coalesce(r->>'btype',''),80), left(coalesce(r->>'ask_for',''),160), left(coalesce(r->>'hours',''),160), left(coalesce(r->>'equipment',''),1000), 'import') returning id into i;
    ids := ids || i; n := n + 1;
  end loop;
  if p_to is not null and n > 0 then perform public.sales_assign(ids, p_to, null, p_days); end if;
  return jsonb_build_object('added', n, 'dupes', d, 'no_name', b);
end $$;
-- A new key for the website plugin. Shown once; only its fingerprint is kept.
create function public.sales_new_form_key() returns text language plpgsql security definer set search_path to '' as $$
declare k text := encode(extensions.gen_random_bytes(24),'hex');
begin if public.sales_level() is distinct from 'manager' then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.sales_settings set data = data || jsonb_build_object('form_key', encode(extensions.digest(k,'sha256'),'hex')), updated_at = now() where id = 1; return k; end $$;

/* ---------- 12. What the app reads ---------- */
create function public.sales_boot() returns jsonb language plpgsql security definer set search_path to '' as $$
declare lvl text := public.sales_level(); me text := public.my_pid(); c jsonb := public.sales_cfg();
begin
  if lvl is null then raise exception 'not allowed' using errcode = '42501'; end if;
  perform public.sales_sweep();
  return jsonb_build_object('level', lvl, 'me', me, 'cfg', case when lvl = 'manager' then (c - 'form_key') || jsonb_build_object('form_key_set', coalesce(c->>'form_key','') <> '') else jsonb_build_object('owner_days',c->'owner_days','self_claim',c->'self_claim','agent_prices',c->'agent_prices','text_on',c->'text_on','email_on',c->'email_on','call_on',c->'call_on','ai_on',c->'ai_on','test_mode',c->'test_mode','postal',c->'postal','contract_lead_days',c->'contract_lead_days') end,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'role',p.role,'phone',p.phone,'signed_in',p.user_id is not null,'email',case when lvl = 'manager' then p.email end,'agent',to_jsonb(a) - 'person' - case when lvl = 'manager' or p.id = me then '' else 'start_place' end - case when lvl = 'manager' or p.id = me then '' else 'start_lat' end - case when lvl = 'manager' or p.id = me then '' else 'start_lng' end) order by p.name),'[]') from public.people p left join public.sales_agents a on a.person = p.id where public.sales_is_seller(p.id)),
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.name),'[]') from public.sales_templates t),
    'appts', (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('company', l.company, 'address', l.address) order by q.at),'[]') from public.sales_appts q join public.sales_leads l on l.id = q.lead where q.status = 'booked' and q.at > now() - interval '12 hours' and (lvl = 'manager' or q.who = me)),
    'unread', (select count(*) from public.sales_messages m join public.sales_leads l on l.id = m.lead where m.dir = 'in' and m.read_at is null and (lvl = 'manager' or (l.owner = me and public.sales_live(l)) or (not public.sales_live(l)))),
    'drafts', (select count(*) from public.sales_messages m join public.sales_leads l on l.id = m.lead where m.status = 'draft' and (lvl = 'manager' or (l.owner = me and public.sales_live(l)))),
    'spam', case when lvl = 'manager' then (select count(*) from public.sales_submissions where status = 'spam' and received_at > now() - interval '14 days') end);
end $$;
create function public.sales_lead(p_lead uuid) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare l public.sales_leads;
begin
  if not public.sales_can(p_lead) then return null; end if;
  select * into l from public.sales_leads where id = p_lead;
  return jsonb_build_object('lead', to_jsonb(l), 'own', public.sales_own(p_lead),
    'messages', (select coalesce(jsonb_agg(to_jsonb(m) - 'token' - 'provider_id' - 'claimed_at' order by m.created_at),'[]') from (select * from public.sales_messages where lead = p_lead and status <> 'replaced' order by created_at desc limit 200) m),
    'calls', (select coalesce(jsonb_agg(to_jsonb(c) - 'provider_id' order by c.at),'[]') from public.sales_calls c where c.lead = p_lead and c.outcome is not null),
    'visits', (select coalesce(jsonb_agg(to_jsonb(v) order by v.at),'[]') from public.sales_visits v where v.lead = p_lead),
    'appts', (select coalesce(jsonb_agg(to_jsonb(a) order by a.at),'[]') from public.sales_appts a where a.lead = p_lead),
    'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at),'[]') from public.sales_events e where e.lead = p_lead),
    'consents', (select coalesce(jsonb_agg(to_jsonb(k) order by k.at),'[]') from public.sales_consents k where k.lead = p_lead),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('channel',b.channel,'reason',b.reason,'at',b.at)),'[]') from public.sales_blocks b where b.address in (l.phone_e164, l.email_key)),
    'can', jsonb_build_object('sms', public.sales_check(l,'sms',false), 'email', public.sales_check(l,'email',false), 'call', case when l.phone_e164 is null then 'no_phone' when public.sales_blocked(l.phone_e164,'call') then 'blocked' end));
end $$;
create function public.sales_inbox() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare lvl text := public.sales_level(); me text := public.my_pid();
begin
  if lvl is null then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.unread > 0 desc, x.draft is not null desc, x.at desc),'[]') from (
    select l.id, l.company, l.contact, l.owner, z.channel, z.dir, left(z.body,160) body, z.created_at at, (select count(*) from public.sales_messages u where u.lead = l.id and u.dir = 'in' and u.read_at is null) unread, (select id from public.sales_messages d where d.lead = l.id and d.status = 'draft' limit 1) draft
    from public.sales_leads l join lateral (select * from public.sales_messages m where m.lead = l.id and m.status not in ('replaced','cancelled','draft') order by m.created_at desc limit 1) z on true
    where lvl = 'manager' or l.owner = me or not public.sales_live(l) order by z.created_at desc limit 200) x);
end $$;
create function public.sales_campaigns_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('counts', (select coalesce(jsonb_object_agg(s, n),'{}') from (select status s, count(*) n from public.sales_targets t where t.campaign = c.id group by 1) q), 'outcomes', (select coalesce(jsonb_object_agg(o, n),'{}') from (select outcome o, count(*) n from public.sales_targets t where t.campaign = c.id and outcome is not null group by 1) q),
    'skips', (select coalesce(jsonb_object_agg(o, n),'{}') from (select why o, count(*) n from public.sales_targets t where t.campaign = c.id and status in ('skipped','stopped') and why is not null group by 1) q)) order by c.created_at desc),'[]')
  from public.sales_campaigns c where public.sales_level() = 'manager' or (public.sales_level() = 'agent' and c.kind = 'dial' and (c.by = public.my_pid() or c.status = 'running')) $$;
create function public.sales_routes_list() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('stops', (select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'lead',s.lead,'pos',s.pos,'status',s.status,'at',s.at,'company',l.company,'address',l.address,'btype',l.btype,'ask_for',l.ask_for,'contact',l.contact,'phone',l.phone,'hours',l.hours,'equipment',l.equipment,'contract',l.contract,'contract_until',l.contract_until,'lat',l.lat,'lng',l.lng,
    'result',(select jsonb_build_object('outcome',v.outcome,'note',v.note,'by',v.by) from public.sales_visits v where v.stop = s.id order by v.at desc limit 1)) order by s.pos),'[]') from public.sales_stops s join public.sales_leads l on l.id = s.lead where s.route = r.id)) order by r.day desc, r.created_at desc),'[]')
  from (select * from public.sales_routes q where public.sales_route_can(q.id) order by q.day desc, q.created_at desc limit 60) r $$;
create function public.sales_forms() returns jsonb language sql stable security definer set search_path to '' as $$
  select case when public.sales_level() = 'manager' then (select coalesce(jsonb_agg(to_jsonb(s) - 'hash' order by s.received_at desc),'[]') from (select * from public.sales_submissions order by received_at desc limit 100) s) end $$;
create function public.sales_team(p_days int default 30) returns jsonb language sql stable security definer set search_path to '' as $$
  with f as (select now() - make_interval(days => least(greatest(p_days,1),400)) t)
  select case when public.sales_level() is null then null else (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,
    'holds',(select count(*) from public.sales_leads l where l.owner = p.id and public.sales_live(l) and l.stage not in ('Won','Closed')),
    'ending',(select count(*) from public.sales_leads l where l.owner = p.id and public.sales_live(l) and l.stage not in ('Won','Closed') and l.owner_until < now() + interval '3 days'),
    'overdue',(select count(*) from public.sales_leads l where l.owner = p.id and l.stage not in ('Won','Closed') and l.follow_up < (now() at time zone 'America/Los_Angeles')::date),
    'calls',(select count(*) from public.sales_calls c, f where c.by = p.id and c.at > f.t and c.outcome is not null and c.dir = 'out'),'talked',(select count(*) from public.sales_calls c, f where c.by = p.id and c.at > f.t and c.outcome in ('talked','interested','not_interested','callback')),
    'texts',(select count(*) from public.sales_messages m, f where m.by = p.id and m.dir = 'out' and m.channel = 'sms' and m.sent_at > f.t),'emails',(select count(*) from public.sales_messages m, f where m.by = p.id and m.dir = 'out' and m.channel = 'email' and m.sent_at > f.t),
    'doors',(select count(*) from public.sales_visits v, f where v.by = p.id and v.at > f.t),'quotes',(select count(*) from public.sales_events e, f where e.by = p.id and e.kind = 'stage' and e.data->>'to' = 'Estimate sent' and e.at > f.t),'won',(select count(*) from public.sales_events e, f where e.by = p.id and e.kind = 'stage' and e.data->>'to' = 'Won' and e.at > f.t)) order by p.name),'[]')
    from public.people p where public.sales_is_seller(p.id) and (public.sales_level() = 'manager' or p.id = public.my_pid())) end $$;

/* ---------- 13. Locks ---------- */
do $$ declare r record; begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'sales\_%' and c.relname <> 'sales_leads' loop
    execute format('alter table public.%I enable row level security', r.relname); execute format('revoke all on public.%I from public, anon, authenticated', r.relname); execute format('grant all on public.%I to service_role', r.relname); end loop;
  for r in select p.oid::regprocedure::text f, p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and (p.proname like 'sales\_%' or p.proname = 'stamp_sales_lead') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f); execute format('grant execute on function %s to service_role', r.f);
    if r.n in ('sales_level','sales_e164','sales_on_route','sales_boot','sales_lead','sales_inbox','sales_campaigns_list','sales_routes_list','sales_forms','sales_team','sales_assign','sales_claim','sales_block','sales_consent','sales_queue','sales_message_act','sales_outside','sales_read','sales_form_act','sales_ai_ask',
      'sales_campaign_save','sales_campaign_fill','sales_campaign_status','sales_next_dial','sales_log_call','sales_call_start','sales_route_save','sales_route_act','sales_stop_skip','sales_visit','sales_set_geo','sales_appt_save','sales_note','sales_link_site','sales_remove','sales_template_save','sales_set_cfg','sales_set_agent','sales_dupes','sales_import','sales_new_form_key')
      then execute format('grant execute on function %s to authenticated', r.f); end if; end loop;
end $$;
grant all on public.sales_leads to service_role;
insert into public.sales_templates(kind,name,subject,body) values
 ('call','First call','','Hi, this is {agent} with Dunham HVAC. We look after rooftop units and package units for commercial buildings around here. Who handles the heating and air for {company}?'),
 ('email','Introduce Dunham HVAC','Heating and air for {company}','Hi {first},\n\nI am {agent} with Dunham HVAC. We service and repair rooftop units, split systems and exhaust fans for commercial buildings, and I wanted to ask who looks after the equipment at {company}.\n\nIf it helps, we can walk the roof and send you a list of what is there and what shape it is in.\n\nThank you,\n{agent}\nDunham HVAC\n{phone}'),
 ('text','Following up on your request','','Hi {first}, this is {agent} with Dunham HVAC about your request. When is a good time to call?');
update public.sales_templates set body = replace(body, '\n', chr(10));
commit;
