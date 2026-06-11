-- Suggested indexes for the OPS Workspace queries on public.master_orders.
-- These are RECOMMENDATIONS ONLY. Review and run manually in Supabase if the
-- table grows large enough that the OPS workspace feels slow. All use
-- IF NOT EXISTS so they are safe to run more than once.

-- Date range filter + default sort (order_date DESC).
CREATE INDEX IF NOT EXISTS idx_master_orders_order_date
  ON public.master_orders (order_date DESC);

-- Equality / multi-select filter columns.
CREATE INDEX IF NOT EXISTS idx_master_orders_courier_service
  ON public.master_orders (courier_service);

CREATE INDEX IF NOT EXISTS idx_master_orders_current_status
  ON public.master_orders (current_status);

CREATE INDEX IF NOT EXISTS idx_master_orders_payment_method
  ON public.master_orders (payment_method);

CREATE INDEX IF NOT EXISTS idx_master_orders_shopify_status
  ON public.master_orders (shopify_status);

CREATE INDEX IF NOT EXISTS idx_master_orders_shopify_financial_status
  ON public.master_orders (shopify_financial_status);

-- Free-text search across order id / awb / phone / customer name.
-- Requires the pg_trgm extension:
--   CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_master_orders_search_trgm
  ON public.master_orders USING gin (
    order_id gin_trgm_ops,
    order_id_clean gin_trgm_ops,
    awb gin_trgm_ops,
    phone gin_trgm_ops,
    customer_name gin_trgm_ops
  );
