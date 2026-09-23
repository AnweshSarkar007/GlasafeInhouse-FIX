# Uniware order sync

The Uniware integration is read-only and runs inside the existing Express service. It reads sale orders and mirrors them into Supabase; it never creates or changes anything in Uniware. Render remains the runtime, while Supabase `pg_cron`/`pg_net` calls the Bearer-protected Express route.

## Setup

Set these in `backend/.env` for local work and in the Render dashboard for production:

| Variable | Purpose |
|---|---|
| `UNIWARE_BASE_URL` | Tenant base URL, without a trailing slash |
| `UNIWARE_USERNAME` / `UNIWARE_PASSWORD` | Read-only Uniware account credentials |
| `UNIWARE_CLIENT_ID` | OAuth client; defaults to `my-trusted-client` |
| `UNIWARE_SYNC_LOOKBACK_MINUTES` | Incremental search lookback; defaults to 15 |
| `UNIWARE_FETCH_CONCURRENCY` | Concurrent order fetches, clamped to 3–5; defaults to 4 |
| `UNIWARE_BACKFILL_FROM_DATE` | Optional operator backfill start; no default |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` | Existing shared application settings |

Apply `create_uniware_orders.sql`, `create_uniware_order_items.sql`, `create_uniware_shipments.sql`, `create_uniware_order_events.sql`, and `create_uniware_sync_runs.sql` manually in the Supabase SQL editor. SQL files in this repository are not migrations and do not run automatically. There is no RLS, consistent with the service-role-only ingestion tables used by this application.

Deploy the Express change, confirm the service is running, then apply `uniware_sync_cron.sql` after checking its Render URL and Vault secret name. It schedules a request every 10 minutes and uses a 15-minute lookback to cover delayed updates. The SQL reads `CRON_SECRET` from Supabase Vault; never place its value in the SQL file. To disable the schedule, use `select cron.unschedule('uniware-order-sync');`.

## Operations

Manual incremental sync: `node backend/scripts/fetch-uniware-orders.js` (from the repository root; from `backend/`, use `node scripts/fetch-uniware-orders.js`). Manual single order: `node backend/scripts/fetch-uniware-orders.js --single-order=SALE-ORDER-CODE`. The authenticated upload-access route is `POST /api/sync-uniware` with optional JSON `{ "orderCode": "SALE-ORDER-CODE" }`. The cron route is `POST /api/internal/sync-uniware` with `Authorization: Bearer <CRON_SECRET>` and only starts an incremental sync.

If you only have the channel/display order number, find its associated internal Sale Order Code in Uniware and pass that code to the single-order sync. The internal `code` differs from the display code for Shopify orders.

Backfill is operator-run only: `node backend/scripts/uniware-backfill.js --from=YYYY-MM-DD [--to=YYYY-MM-DD]`. If `--from` is absent, `UNIWARE_BACKFILL_FROM_DATE` is required. The script refuses an unbounded backfill. The sync run and per-order outcomes are recorded in `uniware_sync_runs`; transitions are in `uniware_order_events`. Inspect those tables first when troubleshooting.

The in-memory overlap lock covers the one current Render process. A database check also rejects a `RUNNING` sync younger than 20 minutes, while older orphaned runs do not block forever. If the service is scaled horizontally, replace this with a Postgres advisory lock. Common failures: 401 indicates OAuth credentials/token issues; 403 usually indicates missing tenant/facility access; 429 and transient 5xx/network errors retry automatically; timeouts are retried and Supabase upserts bisect timed-out chunks; a malformed tenant URL usually appears as DNS/connection failure.

## First-live-test assumptions

No live Uniware credentials are available yet. Verify these during the first authenticated test; raw payload columns preserve the source response and allow an idempotent corrective backfill:

1. OAuth uses `GET /oauth/token` with query parameters for password grant initially and refresh-token grant thereafter, as specified in Uniware's REST API docs.
2. GST item fields use `igst`, `cgst`, `sgst`, and `utgst` (the normalizer also accepts `*Amount` forms).
3. `paymentMode` values distinguish COD from prepaid as expected.
4. Address role values vary; the normalizer prefers the order billing address and matches shipping address IDs from sale-order items, then falls back to address type values.
5. Sale order codes are globally unique and immutable.
6. Created/updated timestamps may be epoch seconds, epoch milliseconds, or ISO strings; the normalizer handles all three.
7. Search page size 100 and `searchOptions.displayStart`/`displayLength` are accepted by the tenant.
8. The REST API credentials and read access are enabled for this tenant and user. One live order response has now confirmed `saleOrderDTO`, `trackingNumber`, `shippingCourier`, `totalIntegratedGst`/other total tax fields, and `shippingAddressId` mappings.

No frontend changes are part of this integration.
