# COD confirmation RPC rollout and rollback

The optimized SQL is prepared in `backend/sql/get_cod_confirmation_orders_paginated.sql` and is not applied automatically. The one-off diagnostic and index scripts that supported this rollout (`cod_confirmation_diagnostics.sql`, `cod_confirmation_optimization_indexes.sql`) have been removed from the repo after successful rollout; the optimized function definition itself remains in `backend/sql/`.

Apply the function only after JSON parity checks against the saved live function. Apply each `CREATE INDEX CONCURRENTLY` statement as a separate Supabase SQL Editor execution, followed by a separate `ANALYZE public.master_orders;`.

Rollback:

1. Reapply the saved original `CREATE OR REPLACE FUNCTION` definition.
2. Run `NOTIFY pgrst, 'reload schema';`.
3. Revert the application commit containing COD request/cache changes if required.
4. Drop only indexes introduced by this rollout, one statement at a time:

```sql
drop index concurrently if exists public.idx_master_orders_cod_search_trgm;
drop index concurrently if exists public.idx_master_orders_cod_payment_norm_exact;
drop index concurrently if exists public.idx_master_orders_cod_fulfillment_norm_exact;
drop index concurrently if exists public.idx_master_orders_cod_order_date_id;
```

5. Smoke-test confirmation, retry and conversion views, admin/agent visibility, save, retry save, assignment, release, delete, pagination and export.

Do not reset `pg_stat_statements` until the replacement has passed parity and smoke tests. After a successful rollout, reset it and retain a 24-hour comparison of calls, mean execution time, temporary blocks and errors.
