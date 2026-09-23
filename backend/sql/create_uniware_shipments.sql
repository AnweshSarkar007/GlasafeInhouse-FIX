create table if not exists public.uniware_shipments (
  shipping_package_code text primary key, sale_order_code text not null references public.uniware_orders(sale_order_code) on delete cascade,
  package_status text, awb text, courier text, invoice_code text, dispatched_at timestamptz, delivered_at timestamptz,
  weight numeric, collectable_amount numeric, collected_amount numeric, raw_package jsonb
);
create index if not exists idx_uniware_shipments_order on public.uniware_shipments(sale_order_code);
create index if not exists idx_uniware_shipments_awb on public.uniware_shipments(awb);
create index if not exists idx_uniware_shipments_status on public.uniware_shipments(package_status);
