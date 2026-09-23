-- Reference only. Apply manually after the Express route is deployed and CRON_SECRET is stored in Supabase Vault.
-- Replace the URL with the active Render service URL if it differs. Never put CRON_SECRET in this file.
select cron.schedule(
  'uniware-order-sync',
  '*/10 * * * *',
  $$
  select net.http_post(
    url := 'https://glasafe-ops-2.onrender.com/api/internal/sync-uniware',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'CRON_SECRET'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
  $$
);
