-- OPS Workspace order listing.
-- Reads ONLY from public.master_orders, which is keyed by order_id_clean
-- (ON CONFLICT (order_id_clean) in update_master_orders), so every order
-- appears exactly once here -- no Shopify-side duplicates leak through.
--
-- Financial status comes from master_orders.shopify_financial_status.
-- Fulfillment status comes from master_orders.shopify_status.

-- Drop previous signatures so adding parameters does not leave ambiguous
-- overloads behind.
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text[], text[], text, text[], text[], text[], integer, integer
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text[], text[], text, text[], text[], text[], text, integer, integer
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text[], text[], text, text[], text[], text[], text, boolean, integer, integer
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text[], text[], text, text[], text[], text[], text, boolean, uuid, text, integer, integer
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text[], text[], text, text[], text[], text[], text, boolean, uuid, text, integer, integer, text
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text, text[], text[], text, text[], text[], text[], text, boolean, uuid, text, integer, integer, text
);
drop function if exists public.get_ops_workspace_orders_paginated(
  text, date, date, text, text[], text[], text, text[], text[], text[], text[], boolean, uuid, text, integer, integer, text
);

create or replace function public.get_ops_workspace_orders_paginated(
  p_search text default '',
  p_date_from date default null,
  p_date_to date default null,
  p_awb_filter text default 'ALL',
  p_fulfillment_filter text default 'ALL',
  p_fulfillment_statuses text[] default null,
  p_financial_statuses text[] default null,
  p_cancelled text default 'ALL',
  p_payment_methods text[] default null,
  p_courier_names text[] default null,
  p_courier_statuses text[] default null,
  p_action_marks text[] default null,
  p_include_filters boolean default true,
  p_current_user_id uuid default null,
  p_current_user_role text default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'asc'
)
returns jsonb
language sql
stable
as $$
with params as (
  select
    trim(coalesce(p_search, '')) as search,
    p_date_from as date_from,
    p_date_to as date_to,
    case
      when p_date_from is not null then (p_date_from::timestamp at time zone 'Asia/Kolkata')
    end as start_at,
    case
      when p_date_to is not null then ((p_date_to + 1)::timestamp at time zone 'Asia/Kolkata')
    end as end_at,
    upper(trim(coalesce(p_awb_filter, 'ALL'))) as awb_filter,
    upper(trim(coalesce(p_fulfillment_filter, 'ALL'))) as fulfillment_filter,
    nullif(p_fulfillment_statuses, '{}') as fulfillment_statuses,
    nullif(p_financial_statuses, '{}') as financial_statuses,
    upper(trim(coalesce(p_cancelled, 'ALL'))) as cancelled,
    nullif(p_payment_methods, '{}') as payment_methods,
    nullif(p_courier_names, '{}') as courier_names,
    nullif(p_courier_statuses, '{}') as courier_statuses,
    coalesce(p_action_marks, '{}') as action_marks,
    coalesce(p_include_filters, true) as include_filters,
    upper(trim(coalesce(p_current_user_role, ''))) as current_user_role,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 100) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir
),
team_base as (
  select
    mo.id,
    mo.order_id_clean,
    mo.order_id,
    mo.order_date,
    mo.shopify_status,
    mo.shopify_financial_status,
    mo.cancelled_at,
    mo.payment_method,
    mo.courier_service,
    mo.awb,
    mo.current_status,
    mo.customer_name,
    mo.phone,
    mo.quick_dispatch_status,
    mo.quick_dispatch_at,
    mo.quick_dispatch_by_name,
    mo.quick_dispatch_by_user_id,
    mo.quick_dispatch_remarks,
    mo.cancelled_manually_at_shopify,
    mo.cancelled_manually_at,
    mo.punch_status,
    mo.punched_at,
    mo.punched_by_name,
    mo.punched_by_user_id,
    mo.punch_remarks,
    mo.ops_remarks,
    mo.ops_notes,
    mo.ops_assigned_to_user_id,
    mo.ops_assigned_to_name,
    mo.ops_assigned_at,
    coalesce(mo.quick_dispatch_by_name, qd.employee_name) as quick_dispatch_actor_name,
    coalesce(mo.punched_by_name, pu.employee_name) as punch_actor_name,
    upper(trim(coalesce(mo.quick_dispatch_status, ''))) in ('DISPATCHED', 'QUICK DISPATCHED') as is_quick_dispatched,
    upper(trim(coalesce(mo.punch_status, ''))) = 'PUNCHED' as is_punched,
    coalesce(mo.cancelled_manually_at_shopify, false) as is_manually_cancelled,
    mo.ops_assigned_to_user_id = p.current_user_id as ops_assigned_to_me,
    (
      upper(trim(coalesce(mo.quick_dispatch_status, ''))) in ('DISPATCHED', 'QUICK DISPATCHED')
      or upper(trim(coalesce(mo.punch_status, ''))) = 'PUNCHED'
      or coalesce(mo.cancelled_manually_at_shopify, false) = true
    ) as is_marked
  from public.master_orders mo
  left join public.employee_users qd on qd.id = mo.quick_dispatch_by_user_id
  left join public.employee_users pu on pu.id = mo.punched_by_user_id
  cross join params p
  where
    (
      p.search = ''
      or mo.order_id_clean ilike '%' || p.search || '%'
      or mo.order_id ilike '%' || p.search || '%'
      or coalesce(mo.awb, '') ilike '%' || p.search || '%'
      or coalesce(mo.phone, '') ilike '%' || p.search || '%'
      or coalesce(mo.customer_name, '') ilike '%' || p.search || '%'
    )
    and (p.start_at is null or (mo.order_date is not null and mo.order_date >= p.start_at))
    and (p.end_at is null or (mo.order_date is not null and mo.order_date < p.end_at))
    and (
      p.cancelled = 'ALL'
      or (p.cancelled = 'YES' and mo.cancelled_at is not null)
      or (p.cancelled = 'NO' and mo.cancelled_at is null)
    )
    and (
      p.fulfillment_filter = 'ALL'
      or (p.fulfillment_filter = 'UNFULFILLED' and upper(trim(coalesce(mo.shopify_status, ''))) = 'UNFULFILLED')
      or (p.fulfillment_filter = 'FULFILLED' and upper(trim(coalesce(mo.shopify_status, ''))) = 'FULFILLED')
    )
    and (
      p.awb_filter = 'ALL'
      or (p.awb_filter = 'AWB_NOT_GENERATED' and nullif(trim(coalesce(mo.awb, '')), '') is null)
      or (p.awb_filter = 'AWB_GENERATED' and nullif(trim(coalesce(mo.awb, '')), '') is not null)
    )
),
team_filter_scoped as (
  select b.*
  from team_base b
  cross join params p
  where
    (p.financial_statuses is null or b.shopify_financial_status = any (p.financial_statuses))
    and (p.payment_methods is null or b.payment_method = any (p.payment_methods))
    and (p.courier_names is null or b.courier_service = any (p.courier_names))
    and (p.courier_statuses is null or b.current_status = any (p.courier_statuses))
),
financial_filter_options as (
  select b.shopify_financial_status
  from team_base b
  cross join params p
  where
    (p.payment_methods is null or b.payment_method = any (p.payment_methods))
    and (p.courier_names is null or b.courier_service = any (p.courier_names))
    and (p.courier_statuses is null or b.current_status = any (p.courier_statuses))
),
payment_filter_options as (
  select b.payment_method
  from team_base b
  cross join params p
  where
    (p.financial_statuses is null or b.shopify_financial_status = any (p.financial_statuses))
    and (p.courier_names is null or b.courier_service = any (p.courier_names))
    and (p.courier_statuses is null or b.current_status = any (p.courier_statuses))
),
courier_status_filter_options as (
  select b.current_status
  from team_base b
  cross join params p
  where
    (p.financial_statuses is null or b.shopify_financial_status = any (p.financial_statuses))
    and (p.payment_methods is null or b.payment_method = any (p.payment_methods))
    and (p.courier_names is null or b.courier_service = any (p.courier_names))
),
team_filtered as (
  select f.*
  from team_filter_scoped f
  cross join params p
  where
    (not ('QUICK_DISPATCHED' = any(p.action_marks)) or f.is_quick_dispatched = true)
    and (not ('NOT_QUICK_DISPATCHED' = any(p.action_marks)) or f.is_quick_dispatched = false)
    and (not ('PUNCH' = any(p.action_marks)) or f.is_punched = true)
    and (not ('NOT_PUNCH' = any(p.action_marks)) or f.is_punched = false)
    and (not ('MANUALLY_CANCELLED' = any(p.action_marks)) or f.is_manually_cancelled = true)
),
filtered as (
  select tf.*
  from team_filtered tf
  cross join params p
  where
    p.current_user_role = 'ADMIN'
    or tf.ops_assigned_to_user_id is null
    or tf.ops_assigned_to_user_id = p.current_user_id
),
summary as (
  select
    count(*)::int as team_total_count,
    count(*) filter (
      where is_quick_dispatched = false
        and is_punched = false
        and is_manually_cancelled = false
    )::int as pending_dispatch_count,
    count(*) filter (
      where is_quick_dispatched = true
    )::int as quick_dispatched_count,
    count(*) filter (
      where is_punched = true
    )::int as punch_count,
    count(*) filter (
      where is_manually_cancelled = true
    )::int as manual_cancelled_count
  from filtered
),
total as (
  select count(*)::int as total_count from filtered
),
paged as (
  select f.*
  from filtered f
  order by
    f.is_marked asc,
    case when (select sort_dir from params) = 'asc' then f.order_date end asc nulls last,
    case when (select sort_dir from params) = 'desc' then f.order_date end desc nulls last,
    f.order_id_clean asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
)
select jsonb_build_object(
  'totalCount', (select total_count from total),
    'summary', jsonb_build_object(
    'totalMatchingCount', (select team_total_count from summary),
    'teamTotalCount', (select team_total_count from summary),
    'pendingDispatchCount', (select pending_dispatch_count from summary),
    'quickDispatchedCount', (select quick_dispatched_count from summary),
    'punchCount', (select punch_count from summary),
    'manualCancelledCount', (select manual_cancelled_count from summary)
  ),
  'page', (select page from params),
  'pageSize', (select page_size from params),
  'totalPages', case
    when (select page_size from params) > 0
      then ceil((select total_count from total)::numeric / (select page_size from params))::int
    else 0
  end,
  'filters', case
    when (select include_filters from params) then jsonb_build_object(
      'fulfillmentStatuses', coalesce((
        select jsonb_agg(distinct shopify_status order by shopify_status)
        from team_filter_scoped
        where nullif(trim(coalesce(shopify_status, '')), '') is not null
      ), '[]'::jsonb),
      'financialStatuses', coalesce((
        select jsonb_agg(distinct shopify_financial_status order by shopify_financial_status)
        from financial_filter_options
        where nullif(trim(coalesce(shopify_financial_status, '')), '') is not null
      ), '[]'::jsonb),
      'paymentMethods', coalesce((
        select jsonb_agg(distinct payment_method order by payment_method)
        from payment_filter_options
        where nullif(trim(coalesce(payment_method, '')), '') is not null
      ), '[]'::jsonb),
      'courierNames', coalesce((
        select jsonb_agg(distinct courier_service order by courier_service)
        from team_filter_scoped
        where nullif(trim(coalesce(courier_service, '')), '') is not null
      ), '[]'::jsonb),
      'courierStatuses', coalesce((
        select jsonb_agg(distinct current_status order by current_status)
        from courier_status_filter_options
        where nullif(trim(coalesce(current_status, '')), '') is not null
      ), '[]'::jsonb)
    )
    else '{}'::jsonb
  end,
      'data', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'order_id_clean', p.order_id_clean,
        'order_id', p.order_id,
        'order_date', p.order_date,
        'shopify_status', p.shopify_status,
        'shopify_financial_status', p.shopify_financial_status,
        'cancelled', p.cancelled_at is not null,
        'cancelled_at', p.cancelled_at,
        'payment_method', p.payment_method,
        'courier_service', p.courier_service,
        'awb', p.awb,
        'current_status', p.current_status,
        'customer_name', p.customer_name,
        'phone', p.phone,
        'quick_dispatch_status', p.quick_dispatch_status,
        'quick_dispatch_at', p.quick_dispatch_at,
        'quick_dispatch_by_name', p.quick_dispatch_by_name,
        'quick_dispatch_by_user_id', p.quick_dispatch_by_user_id,
        'quick_dispatch_remarks', p.quick_dispatch_remarks,
        'quick_dispatch_actor_name', p.quick_dispatch_actor_name,
        'cancelled_manually_at_shopify', p.cancelled_manually_at_shopify,
        'cancelled_manually_at', p.cancelled_manually_at,
        'is_quick_dispatched', p.is_quick_dispatched,
        'is_manually_cancelled', p.is_manually_cancelled,
        'punch_status', p.punch_status,
        'punched_at', p.punched_at,
        'punched_by_name', p.punched_by_name,
        'punched_by_user_id', p.punched_by_user_id,
        'punch_remarks', p.punch_remarks,
        'punch_actor_name', p.punch_actor_name,
        'is_punched', p.is_punched,
        'is_marked', p.is_marked,
        'ops_remarks', p.ops_remarks,
        'ops_notes', p.ops_notes
        ,'ops_assigned_to_user_id', p.ops_assigned_to_user_id
        ,'ops_assigned_to_name', p.ops_assigned_to_name
        ,'ops_assigned_at', p.ops_assigned_at
        ,'ops_assigned_to_me', p.ops_assigned_to_me
      )
      order by
        p.is_marked asc,
        case when (select sort_dir from params) = 'asc' then p.order_date end asc nulls last,
        case when (select sort_dir from params) = 'desc' then p.order_date end desc nulls last,
        p.order_id_clean asc
    )
    from paged p
  ), '[]'::jsonb)
);
$$;

notify pgrst, 'reload schema';
