-- Runs the sender every minute. Run after the function is deployed and CRON_SECRET is saved both in the function's
-- secrets and in Vault under the name sales_cron_secret. It sends nothing while texts and email are switched off.
select cron.schedule('sales-tick', '* * * * *', $$
  select net.http_post(url := 'https://ewhfdyasrnvrcicnorcv.supabase.co/functions/v1/sales/tick',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'sales_cron_secret')), body := '{}'::jsonb, timeout_milliseconds := 50000)
$$);
