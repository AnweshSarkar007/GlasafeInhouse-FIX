-- Optional performance indexes for Reports.
-- Non-destructive: safe to run repeatedly.

create index if not exists idx_order_journey_logs_event_date_order
  on public.order_journey_logs (event_date, order_id_clean);

create index if not exists idx_order_journey_logs_created_at
  on public.order_journey_logs (created_at);

create index if not exists idx_order_journey_logs_transition_at
  on public.order_journey_logs (transition_at);

create index if not exists idx_order_journey_logs_order_id
  on public.order_journey_logs (order_id_clean, id);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'order_journey_logs'
      and column_name = 'agent_name'
  ) then
    execute 'create index if not exists idx_order_journey_logs_agent_name on public.order_journey_logs (agent_name)';
  end if;
end $$;

create index if not exists idx_order_logs_order_created
  on public.order_logs (order_id_clean, created_at desc, id desc);

create index if not exists idx_order_logs_action_created
  on public.order_logs (action_id, created_at);

create index if not exists idx_order_logs_ndr_created
  on public.order_logs (created_at, agent_user_id, order_id_clean)
  where queue_type = 'NDR' or action_section = 'NDR';

create index if not exists idx_order_logs_ndr_daily_report
  on public.order_logs (created_at, order_id_clean, id desc)
  include (agent_user_id, agent_name, awb_at_action, status_at_action, field_name, new_value)
  where queue_type = 'NDR'
     or action_section = 'NDR'
     or upper(coalesce(status_at_action, '')) like 'NDR%';

create index if not exists idx_master_orders_order_id_clean
  on public.master_orders (order_id_clean);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'master_orders'
      and column_name = 'current_stage'
  ) then
    execute 'create index if not exists idx_master_orders_current_stage on public.master_orders (current_stage)';
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'master_orders'
      and column_name = 'current_status'
  ) then
    execute 'create index if not exists idx_master_orders_current_status on public.master_orders (current_status)';
  end if;
end $$;

create index if not exists idx_employee_users_is_active
  on public.employee_users (is_active);

create index if not exists idx_employee_users_normalized_name
  on public.employee_users ((public.normalize_agent_name(employee_name)))
  where is_active = true;

create index if not exists idx_employee_users_normalized_email
  on public.employee_users ((lower(trim(email))))
  where is_active = true;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'users'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'active'
  ) then
    execute 'create index if not exists idx_users_active on public.users (active)';
  end if;
end $$;
