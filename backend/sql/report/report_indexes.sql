create index if not exists idx_master_orders_order_date
  on public.master_orders (order_date desc);

create index if not exists idx_master_orders_payment_method
  on public.master_orders (payment_method);

create index if not exists idx_master_orders_current_status
  on public.master_orders (current_status);

create index if not exists idx_shopify_order_id_clean_expr
  on public.shopify ((replace(name, '#', '')));

create index if not exists idx_master_orders_punched_at
  on public.master_orders (punched_at desc);

create index if not exists idx_master_orders_punched_by_name_punched_at
  on public.master_orders (punched_by_name, punched_at desc);

create index if not exists idx_master_orders_order_id_clean
  on public.master_orders (order_id_clean);

create index if not exists idx_order_journey_logs_order_event_type
  on public.order_journey_logs (order_id_clean, event_type, id desc);

create index if not exists idx_order_journey_logs_order_transition_at
  on public.order_journey_logs (order_id_clean, transition_at desc, id desc);

create index if not exists idx_deleted_journey_events_lookup
  on public.deleted_journey_events (order_id_clean, event_date, event_type, transition_code);
