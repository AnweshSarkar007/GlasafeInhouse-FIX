-- COD confirmation candidates. Review EXPLAIN output before applying.
-- Supabase SQL Editor wraps multi-statement submissions in a transaction;
-- execute each CREATE INDEX CONCURRENTLY statement separately.
-- No statement in this file is applied automatically by the application.

-- Lets the optimized search prefilter use pg_trgm while the original OR
-- predicates remain as an exact semantic recheck.
create index concurrently if not exists idx_master_orders_cod_search_trgm
on public.master_orders using gin (
  (
    coalesce(order_id_clean, '') || ' ' ||
    coalesce(order_id, '') || ' ' ||
    coalesce(awb, '') || ' ' ||
    coalesce(phone, '') || ' ' ||
    coalesce(customer_name, '')
  ) gin_trgm_ops
);

-- Match the RPC's payment and fulfillment normalization exactly.
create index concurrently if not exists idx_master_orders_cod_payment_norm_exact
on public.master_orders (upper(coalesce(payment_method, 'UNKNOWN')));

create index concurrently if not exists idx_master_orders_cod_fulfillment_norm_exact
on public.master_orders (upper(coalesce(shopify_status, 'UNKNOWN')));

-- Stable date/id retrieval after the narrow scope has selected page IDs.
create index concurrently if not exists idx_master_orders_cod_order_date_id
on public.master_orders (order_date, order_id_clean, id);

-- Run separately after the indexes complete:
-- analyze public.master_orders;
