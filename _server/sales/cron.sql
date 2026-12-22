-- The timer. Run after migration.sql and after the function is deployed. It sends nothing while texts and email are switched off.
-- The key is made here, inside the database, and stays in Vault: nobody types it or sees it.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'sales_cron_secret', 'Lets the sales timer call the sales function')
  where not exists (select 1 from vault.secrets where name = 'sales_cron_secret');
create or replace function public.sales_cron_ok(p_key text) returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(length(p_key) > 30 and exists (select 1 from vault.decrypted_secrets s where s.name = 'sales_cron_secret' and extensions.digest(s.decrypted_secret, 'sha256') = extensions.digest(p_key, 'sha256')), false) $$;
revoke all on function public.sales_cron_ok(text) from public, anon, authenticated;
grant execute on function public.sales_cron_ok(text) to service_role;
-- schedule
select cron.schedule('sales-tick', '* * * * *', $$
  select net.http_post(url := 'https://ewhfdyasrnvrcicnorcv.supabase.co/functions/v1/sales/tick',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'sales_cron_secret')), body := '{}'::jsonb, timeout_milliseconds := 50000)
$$);
