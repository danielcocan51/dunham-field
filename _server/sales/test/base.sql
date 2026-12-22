-- A small stand-in for the live Field database, for local tests only. Sample people, no real data.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists auth; create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
create schema if not exists vault; create table if not exists vault.secrets(name text, decrypted_secret text); create or replace view vault.decrypted_secrets as select * from vault.secrets;
create or replace function vault.create_secret(s text, n text, d text) returns void language sql as $$ insert into vault.secrets(name, decrypted_secret) values(n, s) $$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create table public.people(id text primary key default gen_random_uuid()::text, user_id uuid unique references auth.users(id) on delete set null, email text not null unique, name text not null, phone text,
 role text not null constraint people_role_check check(role = any(array['super','admin','foreman','tech','office','customer'])), crew text references public.people(id), it boolean not null default false, acct_admin boolean not null default false,
 can_price boolean not null default false, can_survey boolean not null default false, perms jsonb not null default '{}', active boolean not null default true, created_at timestamptz not null default now());
create function public.my_role() returns text language sql stable security definer set search_path to 'public' as $$ select role from public.people where user_id = auth.uid() and active and role <> 'customer' $$;
create function public.my_pid() returns text language sql stable security definer set search_path to 'public' as $$ select id from public.people where user_id = auth.uid() and active $$;
create function public.my_acct_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select coalesce((select acct_admin or it or role in ('super','admin') from public.people where user_id = auth.uid() and active and role <> 'customer'), false) $$;
create function public.my_can_survey() returns boolean language sql stable security definer set search_path to 'public' as $$ select coalesce((select can_survey from public.people where user_id = auth.uid() and active and role <> 'customer'), false) $$;
create function public.my_perm(k text) returns boolean language sql stable security definer set search_path to 'public' as $$ select (select (perms->>k)::boolean from public.people where user_id = auth.uid() and active and role <> 'customer' limit 1) $$;
create function public.my_price_read() returns boolean language sql stable security definer set search_path to 'public' as $$ select coalesce((select role in ('super','admin','office') or it or (role = 'foreman' and can_price) from public.people where user_id = auth.uid() and active and role <> 'customer'), false) $$;
alter table public.people enable row level security;
create policy people_read on public.people for select to authenticated using (my_role() is not null);
create policy people_self_read on public.people for select to authenticated using (user_id = auth.uid());
create policy people_write on public.people for all to authenticated using (my_role() = any(array['super','admin'])) with check (my_role() = any(array['super','admin']));
create table public.locs(id text primary key, data jsonb not null default '{}', updated_at timestamptz default now());
alter table public.locs enable row level security;
create policy locs_read on public.locs for select to authenticated using (my_role() is not null);
insert into public.locs values('sample-site','{"name":"Sample Plaza"}');
create table public.sales_leads(id uuid primary key default gen_random_uuid(), company text not null check(length(trim(company)) between 1 and 160), contact text not null default '' check(length(contact)<=160), phone text not null default '' check(length(phone)<=60),
 email text not null default '' check(length(email)<=254), address text not null default '' check(length(address)<=300), stage text not null default 'New' check(stage = any(array['New','Contacted','Visual assessment','Estimate sent','Won','Closed'])),
 follow_up date, notes text not null default '' check(length(notes)<=6000), diagnostics int not null default 0 check(diagnostics between 0 and 9999), cleanings int not null default 0 check(cleanings between 0 and 9999),
 diagnostic_rate numeric check(diagnostic_rate>=0 and diagnostic_rate<100000000), cleaning_rate numeric check(cleaning_rate>=0 and cleaning_rate<100000000), revision uuid not null default gen_random_uuid(), updated_at timestamptz not null default now(), updated_by uuid not null default auth.uid());
create function public.stamp_sales_lead() returns trigger language plpgsql set search_path to '' as $$ begin if TG_OP='UPDATE' then new.id:=old.id; end if; new.updated_by:=auth.uid();new.updated_at:=now();new.revision:=gen_random_uuid(); return new; end $$;
create trigger sales_stamp before insert or update on public.sales_leads for each row execute function public.stamp_sales_lead();
alter table public.sales_leads enable row level security;
revoke all on public.sales_leads from anon, authenticated; grant select, insert, update on public.sales_leads to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000001','boss@example.com'),('00000000-0000-0000-0000-000000000002','it@example.com'),('00000000-0000-0000-0000-000000000003','ana@example.com'),('00000000-0000-0000-0000-000000000004','ben@example.com'),('00000000-0000-0000-0000-000000000005','tech@example.com'),('00000000-0000-0000-0000-000000000006','cust@example.com');
create policy sales_team on public.sales_leads for all to authenticated using (exists(select 1 from public.people p where p.active and p.user_id=(select auth.uid()) and p.id in ('daniel','mark')));
insert into public.people(id,user_id,email,name,phone,role,it) values ('mark','00000000-0000-0000-0000-000000000001','boss@example.com','Mark Sample','(951) 555-0101','super',false),('daniel','00000000-0000-0000-0000-000000000002','it@example.com','Daniel Sample','(951) 555-0102','admin',true),
 ('david','00000000-0000-0000-0000-000000000005','tech@example.com','David Tech','(951) 555-0105','tech',false),('c1','00000000-0000-0000-0000-000000000006','cust@example.com','Cust Omer','','customer',false);
