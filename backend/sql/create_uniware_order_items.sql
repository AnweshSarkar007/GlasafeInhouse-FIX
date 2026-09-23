create table if not exists public.uniware_order_items (
  sale_order_code text not null references public.uniware_orders(sale_order_code) on delete cascade,
  sale_order_item_code text not null, item_sku text, item_name text, quantity numeric, status_code text,
  selling_price numeric, igst numeric, cgst numeric, sgst numeric, utgst numeric, raw_item jsonb,
  primary key (sale_order_code, sale_order_item_code)
);
create index if not exists idx_uniware_items_status on public.uniware_order_items(status_code);
create index if not exists idx_uniware_items_sku on public.uniware_order_items(item_sku);
