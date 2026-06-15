-- Required for scoped Shopify sync/master-order consolidation.
-- Without these indexes, even a 15-day sync can scan full source tables and hit
-- Supabase statement timeouts.

create index if not exists idx_shopify_order_latest
  on public.shopify (order_id_clean, updated_at desc, created_at desc, auto_id desc)
  where order_id_clean is not null;

create index if not exists idx_delhivery_reference_no
  on public.delhivery (reference_no);

create index if not exists idx_shiprocket_order_id_clean
  on public.shiprocket (order_id_clean);
