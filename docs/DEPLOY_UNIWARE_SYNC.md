# Deploy Uniware order sync

The Uniware sync has been verified locally: OAuth succeeded, a direct order read succeeded, and an incremental run synced 15 orders. The incremental run was manual; cron is not enabled yet. This checklist covers pushing the feature branch and enabling production scheduling.

## 1. Push the feature branch to GitHub

Run these commands from the repository root (`C:\Users\TURN TURTLE\glasafe-ops`). The project workflow uses a feature branch and pull request to `main`; merging to `main` triggers Render's automatic deployment.

```powershell
git switch -c abhra/uniware-order-sync
git status --short
git add CLAUDE.md backend/.env.example backend/server.js backend/scripts/fetch-uniware-orders.js backend/scripts/uniware-backfill.js backend/sql/create_uniware_orders.sql backend/sql/create_uniware_order_items.sql backend/sql/create_uniware_shipments.sql backend/sql/create_uniware_order_events.sql backend/sql/create_uniware_sync_runs.sql backend/sql/uniware_sync_cron.sql backend/test/uniware.test.js backend/uniware docs/UNIWARE_SYNC.md docs/WORKLOG.md docs/DEPLOY_UNIWARE_SYNC.md
git diff --cached --check
git diff --cached --stat
git commit -m "Add read-only Uniware order sync"
git push -u origin abhra/uniware-order-sync
```

If `abhra/uniware-order-sync` already exists locally, use `git switch abhra/uniware-order-sync` instead of creating it. Review the staged file list before committing. Do not stage `.env` files or paste secrets into Git. Open a pull request from `abhra/uniware-order-sync` to `main`; merge it after review to trigger Render deployment.

## 2. Configure Render

In the Render service environment, add the Uniware values:

| Key | Value |
|---|---|
| `UNIWARE_BASE_URL` | `https://glasafe.unicommerce.co.in` (confirm this is the REST base host for the tenant) |
| `UNIWARE_USERNAME` | The REST-enabled Uniware user |
| `UNIWARE_PASSWORD` | That user's Uniware login password |
| `UNIWARE_CLIENT_ID` | `my-trusted-client` |
| `UNIWARE_SYNC_LOOKBACK_MINUTES` | `15` |
| `UNIWARE_FETCH_CONCURRENCY` | `4` |

`CRON_SECRET`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` are already present in Render. Do not put credential values in this document or commit them.

## 3. Confirm Supabase tables and Vault secret

The successful local sync indicates the five Uniware tables exist in the Supabase project configured in the local environment. Confirm that it is the same project used by Render. If not, apply these files manually in the Supabase SQL editor, in order:

1. `backend/sql/create_uniware_orders.sql`
2. `backend/sql/create_uniware_order_items.sql`
3. `backend/sql/create_uniware_shipments.sql`
4. `backend/sql/create_uniware_order_events.sql`
5. `backend/sql/create_uniware_sync_runs.sql`

Supabase Vault is separate from Render environment variables. Store the exact Render `CRON_SECRET` value in Vault under the name `CRON_SECRET`.

## 4. Enable the cron job

After the updated Express service is deployed and responding, review `backend/sql/uniware_sync_cron.sql` and confirm its Render URL is the active service URL. Apply it manually in the Supabase SQL editor. It schedules `POST /api/internal/sync-uniware` every 10 minutes. The route checks the Bearer `CRON_SECRET` and records each run in `uniware_sync_runs`.

After 10–20 minutes, inspect recent runs:

```sql
select id, status, synced_orders, failed_orders, api_calls, started_at, finished_at
from public.uniware_sync_runs
order by id desc
limit 10;
```

The SQL file is a reference setup, not an automatic migration. To disable the scheduled job, run `select cron.unschedule('uniware-order-sync');` in Supabase.
