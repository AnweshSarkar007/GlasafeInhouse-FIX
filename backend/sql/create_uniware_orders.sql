create table if not exists public.uniware_orders (
  sale_order_code text primary key, display_order_code text, status text, on_hold boolean not null default false,
  created_at timestamptz, uniware_updated_at timestamptz, customer_code text, customer_name text, customer_email text, customer_phone text,
  payment_type text, payment_mode text, amount_paid numeric, transaction_id text, total_amount numeric,
  billing_address jsonb, shipping_address jsonb, facility_code text, item_count integer, item_status_summary text,
  awb text, courier text, shipping_provider text, invoice_code text, dispatched_at timestamptz, delivered_at timestamptz,
  weight numeric, collectable_amount numeric, collected_amount numeric, payment_reconciled boolean, is_return boolean not null default false, return_status text,
  raw_response jsonb, synced_at timestamptz not null default now()
);
create index if not exists idx_uniware_orders_status on public.uniware_orders(status);
create index if not exists idx_uniware_orders_updated on public.uniware_orders(uniware_updated_at);
create index if not exists idx_uniware_orders_awb on public.uniware_orders(awb);
create index if not exists idx_uniware_orders_facility on public.uniware_orders(facility_code);
create index if not exists idx_uniware_orders_created on public.uniware_orders(created_at);
