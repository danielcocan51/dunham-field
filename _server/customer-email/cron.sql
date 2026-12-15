-- Dunham Field customer emails: run the sender every 5 minutes. NOT APPLIED. Needs Daniel's yes.
-- Run after the function is deployed and its secrets are set. Uses pg_cron and pg_net (both Supabase extensions).
-- Put the same random value in the function secret CRON_SECRET and in Vault as customer_email_cron.
--   select vault.create_secret('<the same random value>', 'customer_email_cron');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('customer-email') where exists (select 1 from cron.job where jobname = 'customer-email');
select cron.schedule('customer-email', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://ewhfdyasrnvrcicnorcv.supabase.co/functions/v1/customer-email',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'customer_email_cron')),
    body := '{"action":"run"}'::jsonb)
$$);
-- To stop it: select cron.unschedule('customer-email');
