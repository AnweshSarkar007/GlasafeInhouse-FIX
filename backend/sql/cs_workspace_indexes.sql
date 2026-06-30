-- Indexes for the CS Workspace query (get_cs_workspace_orders_paginated_v2).
-- RECOMMENDATIONS ONLY. Run manually in the Supabase SQL editor.

-- The `latest_shopify` CTE dedups the WHOLE shopify table on every page load:
--   SELECT DISTINCT ON (order_id_clean) order_id_clean, customer_id
--   FROM public.shopify
--   ORDER BY order_id_clean, updated_at DESC NULLS LAST,
--            created_at DESC NULLS LAST, auto_id DESC
--
-- A plain composite index removed the Sort but EXPLAIN still showed ~7s here,
-- because the scan fetched customer_id from the heap for all ~136k rows. Adding
-- customer_id as an INCLUDE column makes the scan INDEX-ONLY (no heap fetch),
-- which is the actual bottleneck. Run VACUUM (ANALYZE) afterwards so the
-- visibility map lets Postgres use the index-only scan.

DROP INDEX IF EXISTS idx_shopify_orderidclean_recency;

CREATE INDEX idx_shopify_orderidclean_recency
  ON public.shopify (
    order_id_clean,
    updated_at DESC NULLS LAST,
    created_at DESC NULLS LAST,
    auto_id DESC
  )
  INCLUDE (customer_id);

-- Required so the index-only scan above does not fall back to heap fetches:
VACUUM (ANALYZE) public.shopify;

-- NOTE: other join keys are already covered:
--   * master_orders.order_id_clean        -> report_indexes.sql / report_performance_indexes.sql
--   * shopify_customers.customer_id (PK)  -> add_shopify_customers.sql
--
-- Even index-only, this still dedups ~136k rows on EVERY load and grows with the
-- shopify table. The durable fix (step 2) is to denormalize customer_id +
-- store_credit onto master_orders at sync time so latest_shopify disappears
-- entirely and CS becomes a single-table paginated scan (~80ms, like OPS).
