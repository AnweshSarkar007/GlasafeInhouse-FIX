create extension if not exists pg_trgm;

create index if not exists idx_master_orders_order_date
  on public.master_orders (order_date desc);

create index if not exists idx_master_orders_payment_method
  on public.master_orders (payment_method);

create index if not exists idx_master_orders_current_status
  on public.master_orders (current_status);

create index if not exists idx_shopify_order_id_clean_expr
  on public.shopify ((replace(name, '#', '')));

create index if not exists idx_shopify_order_clean_latest
  on public.shopify ((replace(name, '#', '')), updated_at desc, created_at desc, auto_id desc);

create index if not exists idx_shopify_order_clean_created_at
  on public.shopify (
    (
      coalesce(
        nullif(trim(order_id_clean), ''),
        replace(replace(trim(coalesce(name, '')), '#', ''), ' ', '')
      )
    ),
    created_at
  )
  where created_at is not null;

create index if not exists idx_shopify_tags_trgm
  on public.shopify using gin (tags gin_trgm_ops);

create index if not exists idx_master_orders_punched_at
  on public.master_orders (punched_at desc);

create index if not exists idx_master_orders_punched_by_name_punched_at
  on public.master_orders (punched_by_name, punched_at desc);

create index if not exists idx_master_orders_order_id_clean
  on public.master_orders (order_id_clean);

create index if not exists idx_master_orders_cod_report_date
  on public.master_orders (order_date desc, order_id_clean)
  where upper(trim(coalesce(payment_method, ''))) = 'COD';

create index if not exists idx_order_journey_logs_order_event_type
  on public.order_journey_logs (order_id_clean, event_type, id desc);

create index if not exists idx_order_journey_logs_event_type_date_order
  on public.order_journey_logs (event_type, event_date, order_id_clean, transition_at desc, id desc);

create index if not exists idx_order_journey_logs_ofd_cohort_lookup
  on public.order_journey_logs (event_date, order_id_clean, transition_at desc, id desc)
  where event_type = 'OFD';

create index if not exists idx_order_journey_logs_ofd_outcome_lookup
  on public.order_journey_logs (order_id_clean, event_date, transition_at desc, id desc)
  where event_type in ('DELIVERED', 'NDR', 'RTO', 'RTO_MANUAL_DISPATCH', 'RTO_NEW_ORDER_CREATED');

create index if not exists idx_order_journey_logs_order_transition_at
  on public.order_journey_logs (order_id_clean, transition_at desc, id desc);

create index if not exists idx_deleted_journey_events_lookup
  on public.deleted_journey_events (order_id_clean, event_date, event_type, transition_code);

create index if not exists idx_report_order_facts_order_date_ist
  on public.report_order_facts (order_date_ist desc);

create index if not exists idx_report_order_facts_order_date
  on public.report_order_facts (order_date desc, order_id_clean);

create index if not exists idx_report_order_facts_payment_group
  on public.report_order_facts (payment_group);

create index if not exists idx_report_order_facts_payment_order_date
  on public.report_order_facts (payment_group, order_date_ist desc);

create index if not exists idx_report_order_facts_cod_agent_user_ids
  on public.report_order_facts using gin (cod_agent_user_ids);

create index if not exists idx_report_order_facts_abc_agent_user_ids
  on public.report_order_facts using gin (abc_agent_user_ids);

create index if not exists idx_report_order_facts_punched_date
  on public.report_order_facts (punched_date desc);

create index if not exists idx_report_order_facts_punched_date_user
  on public.report_order_facts (punched_date desc, punched_by_user_id);

create index if not exists idx_report_order_facts_punched_by_user_id
  on public.report_order_facts (punched_by_user_id);

create index if not exists idx_report_order_facts_ofd_date
  on public.report_order_facts (ofd_date desc);

create index if not exists idx_report_order_facts_ofd_date_agent
  on public.report_order_facts (ofd_date desc, ofd_agent_user_id);

create index if not exists idx_report_order_facts_ofd_agent_user_id
  on public.report_order_facts (ofd_agent_user_id);

create index if not exists idx_report_order_facts_refreshed_at
  on public.report_order_facts (refreshed_at desc);
