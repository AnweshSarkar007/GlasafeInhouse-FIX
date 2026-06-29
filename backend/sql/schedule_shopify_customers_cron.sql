create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the actual values in Supabase Vault before running this file:
-- select vault.create_secret('https://your-render-app.onrender.com/api/internal/sync-shopify-customers', 'backend_url');
-- select vault.create_secret('replace-with-strong-cron-secret', 'cron_secret');

select
  cron.schedule(
    'shopify-customers-12h',
    '0 */12 * * *',
    $$
    select
      net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'backend_url'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
        ),
        body := '{"mode":"days","days":1}'::jsonb
      );
    $$
  )
where not exists (
  select 1
  from cron.job
  where jobname = 'shopify-customers-12h'
);
