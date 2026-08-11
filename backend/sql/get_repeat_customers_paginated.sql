do $$
declare r record;
begin
  for r in
    select oid::regprocedure as sig
    from pg_proc
    where proname = 'get_repeat_customers_paginated'
      and pronamespace = 'public'::regnamespace
  loop
    execute 'drop function ' || r.sig::text;
  end loop;
end $$;

-- Repeat Customers cohort for one day: customers whose most recent order
-- (shopify_customers.last_order_date) is exactly 60 IST-calendar days before the
-- reference date AND that anchor order is delivered (not RTO / not cancelled).
-- Each qualifying case maps to exactly one master_orders row, so the queue is
-- read straight off master_orders + shopify_customers -- no queue table.
--
-- HAZARD: run this file manually in the Supabase SQL editor.
create or replace function public.get_repeat_customers_paginated(
  p_reference_date date default null,
  p_search text default '',
  p_remark_filter text default 'ALL',
  p_order_status_filter text default 'ALL',
  p_current_user_id uuid default null,
  p_current_user_role text default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'desc'
)
returns jsonb
language sql
stable
set search_path to public, extensions, pg_temp
as $$
with params as (
  select
    coalesce(p_reference_date, (now() at time zone 'Asia/Kolkata')::date) as reference_date,
    trim(coalesce(p_search, '')) as search,
    case when trim(coalesce(p_search, '')) ~ '^#?[0-9]+([[:space:],]+#?[0-9]+)+$'
      then (
        select array_agg(t) filter (where length(t) <= 6)
        from unnest(regexp_split_to_array(regexp_replace(trim(coalesce(p_search, '')), '#', '', 'g'), '[[:space:],]+')) as t
      )
      else null
    end as search_order_ids,
    case when trim(coalesce(p_search, '')) ~ '^#?[0-9]+([[:space:],]+#?[0-9]+)+$'
      then (
        select array_agg(t) filter (where length(t) > 6)
        from unnest(regexp_split_to_array(regexp_replace(trim(coalesce(p_search, '')), '#', '', 'g'), '[[:space:],]+')) as t
      )
      else null
    end as search_awbs,
    upper(trim(coalesce(p_remark_filter, 'ALL'))) as remark_filter,
    upper(trim(coalesce(p_order_status_filter, 'ALL'))) as order_status_filter,
    p_current_user_id as current_user_id,
    upper(trim(coalesce(p_current_user_role, ''))) as current_user_role,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 100) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'desc'))) = 'asc' then 'asc' else 'desc' end as sort_dir
),
target as (
  select (select reference_date from params) - 60 as target_date
),
-- Customers whose most recent order is exactly 60 calendar days before the
-- reference date (IST). last_order_date is maintained by the hourly/daily
-- update_shopify_customers_last_order_date() refresh.
candidate_customers as (
  select
    sc.customer_id,
    sc.customer_name,
    sc.email,
    sc.phone,
    sc.last_order_date
  from public.shopify_customers sc
  cross join target t
  where (sc.last_order_date at time zone 'Asia/Kolkata')::date = t.target_date
),
-- Resolve the one shopify order row that produced last_order_date: direct
-- customer_id match first, normalized-email fallback second (same dual path as
-- update_shopify_customers_last_order_date.sql / founder_dashboard_customers.sql).
matched_order as (
  select distinct on (cc.customer_id)
    cc.customer_id,
    cc.customer_name,
    cc.email,
    cc.phone,
    cc.last_order_date,
    s.order_id_clean
  from candidate_customers cc
  join public.shopify s
    on s.created_at = cc.last_order_date
   and (
        s.customer_id = cc.customer_id
     or (
       s.customer_id is null
       and nullif(trim(coalesce(s.email, '')), '') is not null
       and lower(trim(coalesce(s.email, ''))) = lower(trim(coalesce(cc.email, '')))
     )
   )
  order by cc.customer_id, s.auto_id desc
),
-- Only customers whose anchor order is delivered (RTO/cancelled never qualify).
qualifying as (
  select
    mo.customer_id,
    mo.customer_name,
    mo.email,
    mo.phone,
    mo.last_order_date,
    mo.order_id_clean
  from matched_order mo
  join public.master_orders m
    on m.order_id_clean = mo.order_id_clean
  where upper(trim(coalesce(m.current_status, ''))) = 'DELIVERED'
    and m.cancelled_at is null
),
-- Full cohort with feature columns + all filters except visibility.
cohort as (
  select
    q.customer_id,
    q.customer_name,
    q.email,
    q.phone,
    q.last_order_date,
    q.order_id_clean,
    m.order_id,
    m.order_date,
    m.awb,
    m.current_status,
    m.cancelled_at,
    m.repeat_customer_remark,
    m.repeat_customer_order_status,
    m.repeat_customer_reason,
    m.repeat_customer_notes,
    m.repeat_customer_by,
    m.repeat_customer_by_user_id,
    m.repeat_customer_at,
    m.repeat_customer_assigned_to_user_id,
    m.repeat_customer_assigned_to_name,
    m.repeat_customer_assigned_at
  from qualifying q
  join public.master_orders m
    on m.order_id_clean = q.order_id_clean
  cross join params p
  where
    -- Search filter (multi-ID exact match when the query is all numbers)
    (
      p.search = ''
      or (
        p.search_order_ids is not null
        and regexp_replace(coalesce(q.order_id_clean, ''), '^#', '') = any(p.search_order_ids)
      )
      or (
        p.search_awbs is not null
        and coalesce(m.awb, '') = any(p.search_awbs)
      )
      or (
        p.search_order_ids is null and p.search_awbs is null and (
          coalesce(q.customer_name, '') ilike '%' || p.search || '%'
          or coalesce(q.phone, '') ilike '%' || p.search || '%'
          or coalesce(q.email, '') ilike '%' || p.search || '%'
          or coalesce(m.order_id, '') ilike '%' || p.search || '%'
          or coalesce(m.awb, '') ilike '%' || p.search || '%'
        )
      )
    )
    -- Call-outcome filter
    and (
      p.remark_filter = 'ALL'
      or (p.remark_filter = 'PENDING' and nullif(trim(coalesce(m.repeat_customer_remark, '')), '') is null)
      or (p.remark_filter = 'RECEIVED' and upper(trim(coalesce(m.repeat_customer_remark, ''))) = 'RECEIVED')
      or (p.remark_filter = 'NOT_RECEIVED' and upper(trim(coalesce(m.repeat_customer_remark, ''))) = 'NOT_RECEIVED')
      or (p.remark_filter = 'HOLD' and upper(trim(coalesce(m.repeat_customer_remark, ''))) = 'HOLD')
    )
    -- Re-order status filter; HOLD matches cases held before a re-order decision.
    and (
      p.order_status_filter = 'ALL'
      or (p.order_status_filter = 'ORDER_PLACED' and upper(trim(coalesce(m.repeat_customer_order_status, ''))) = 'ORDER_PLACED')
      or (p.order_status_filter = 'ORDER_NOT_PLACED' and upper(trim(coalesce(m.repeat_customer_order_status, ''))) = 'ORDER_NOT_PLACED')
      or (p.order_status_filter = 'HOLD' and upper(trim(coalesce(m.repeat_customer_remark, ''))) = 'HOLD')
    )
),
-- Visibility filter: ADMIN sees all; agents see only unassigned or their own.
base as (
  select c.*
  from cohort c
  cross join params p
  where
    p.current_user_role = 'ADMIN'
    or c.repeat_customer_assigned_to_user_id is null
    or c.repeat_customer_assigned_to_user_id = p.current_user_id
),
-- Summary counts over the full cohort (team-level, before visibility filter)
summary as (
  select
    count(*)::int as team_total_count,
    count(*) filter (where nullif(trim(coalesce(repeat_customer_remark, '')), '') is null)::int as pending_count,
    count(*) filter (where upper(trim(coalesce(repeat_customer_remark, ''))) = 'RECEIVED')::int as received_count,
    count(*) filter (where upper(trim(coalesce(repeat_customer_remark, ''))) = 'NOT_RECEIVED')::int as not_received_count,
    count(*) filter (where upper(trim(coalesce(repeat_customer_order_status, ''))) = 'ORDER_PLACED')::int as order_placed_count,
    count(*) filter (where upper(trim(coalesce(repeat_customer_order_status, ''))) = 'ORDER_NOT_PLACED')::int as order_not_placed_count
  from cohort
),
visible_total as (
  select count(*)::int as total_count
  from base
),
paged as (
  select b.*
  from base b
  cross join params p
  order by
    case when p.sort_dir = 'asc' then coalesce(b.order_date, b.last_order_date) end asc nulls last,
    case when p.sort_dir = 'desc' then coalesce(b.order_date, b.last_order_date) end desc nulls last,
    b.customer_name asc nulls last,
    b.order_id_clean asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
)
select jsonb_build_object(
  'referenceDate', (select reference_date from params),
  'targetDate', (select target_date from target),
  'summary', jsonb_build_object(
    'totalMatchingCount', (select team_total_count from summary),
    'totalCount', (select team_total_count from summary),
    'pendingCount', (select pending_count from summary),
    'receivedCount', (select received_count from summary),
    'notReceivedCount', (select not_received_count from summary),
    'orderPlacedCount', (select order_placed_count from summary),
    'orderNotPlacedCount', (select order_not_placed_count from summary)
  ),
  'totalCount', (select total_count from visible_total),
  'page', (select page from params),
  'pageSize', (select page_size from params),
  'totalPages', case
    when (select page_size from params) > 0
      then ceil((select total_count from visible_total)::numeric / (select page_size from params))::int
    else 0
  end,
  'data', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'customer_id', b.customer_id,
        'customer_name', b.customer_name,
        'email', b.email,
        'phone', b.phone,
        'last_order_date', b.last_order_date,
        'order_id_clean', b.order_id_clean,
        'order_id', b.order_id,
        'order_date', b.order_date,
        'awb', b.awb,
        'current_status', b.current_status,
        'cancelled_at', b.cancelled_at,
        'repeat_customer_remark', b.repeat_customer_remark,
        'repeat_customer_order_status', b.repeat_customer_order_status,
        'repeat_customer_reason', b.repeat_customer_reason,
        'repeat_customer_notes', b.repeat_customer_notes,
        'repeat_customer_by', b.repeat_customer_by,
        'repeat_customer_by_user_id', b.repeat_customer_by_user_id,
        'repeat_customer_at', b.repeat_customer_at,
        'repeat_customer_assigned_to_user_id', b.repeat_customer_assigned_to_user_id,
        'repeat_customer_assigned_to_name', b.repeat_customer_assigned_to_name,
        'repeat_customer_assigned_at', b.repeat_customer_assigned_at,
        'assigned_to_me', b.repeat_customer_assigned_to_user_id = (select current_user_id from params)
      )
      order by
        case when (select sort_dir from params) = 'asc' then coalesce(b.order_date, b.last_order_date) end asc nulls last,
        case when (select sort_dir from params) = 'desc' then coalesce(b.order_date, b.last_order_date) end desc nulls last,
        b.customer_name asc nulls last,
        b.order_id_clean asc
    )
    from paged b
  ), '[]'::jsonb)
);
$$;

notify pgrst, 'reload schema';
