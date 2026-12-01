-- Enable pg_cron and pg_net extensions (run in Supabase SQL Editor)
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 2a. Store secrets in Supabase Vault (run once with your real service_role key):
-- select vault.create_secret('https://enylnmuwyemnqrfinnrm.supabase.co', 'project_url');
-- select vault.create_secret('<your-service-role-key>', 'secret_key');
--
-- Verify Vault secrets (should return 2 rows):
-- select name from vault.decrypted_secrets where name in ('project_url', 'secret_key');

-- 2b. Schedule the daily-summary Edge Function (cron expressions run in UTC):
--   '0 9 * * *'   -> 09:00 UTC daily
--   '30 3 * * *'  -> 09:00 IST (UTC+05:30) daily
select cron.schedule(
  'daily-summary-job',
  '0 9 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/daily-summary',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'secret_key')
    ),
    body := '{}'::jsonb
  );
  $$
);

-- Verify the job is registered (should return 1 row with active = true):
-- select jobid, schedule, command, active from cron.job where jobname = 'daily-summary-job';
