drop function if exists public.get_founder_customers_dashboard(date, date);

drop index if exists public.idx_report_order_facts_founder_customers;
drop index if exists public.idx_shopify_founder_customers_range_lookup;
drop index if exists public.idx_shopify_founder_customers_customer_lookup;

create index if not exists idx_shopify_founder_customers_range_lookup
  on public.shopify (created_at);

create or replace function public.get_founder_customers_dashboard(
  p_start_date date,
  p_end_date date
)
returns jsonb
language sql
stable
security definer
as $$
with params as (
  select
    p_start_date as start_date,
    p_end_date as end_date,
    'Asia/Kolkata'::text as applied_timezone,
    now() as fallback_last_refreshed_at
),
range_customer_orders as (
  -- Keep this order-shaping logic byte-identical with lifetime_customer_orders_fallback.
  select distinct on (order_key)
    order_key,
    customer_id,
    synced_at,
    order_total,
    is_cancelled,
    is_rto
  from (
    select
      coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
      s.customer_id,
      s.created_at,
      s.updated_at,
      s.auto_id,
      s.synced_at,
      coalesce(nullif(trim(s.total::text), ''), '0')::numeric(14, 2) as order_total,
      (
        s.cancelled_at is not null
        and trim(coalesce(s.cancelled_at::text, '')) <> ''
      ) as is_cancelled,
      (
        upper(trim(coalesce(s.current_status, ''))) in (
          'RTO',
          'RTO IN TRANSIT',
          'RTO_IN_TRANSIT',
          'RTO DELIVERED',
          'RTO_DELIVERED',
          'RTO ACKNOWLEDGED',
          'RTO_ACKNOWLEDGED',
          'RTO NDR',
          'RTO_NDR',
          'RETURNED',
          'RETURNED TO ORIGIN',
          'RETURNED_TO_ORIGIN',
          'RETURNING TO ORIGIN',
          'RETURNING_TO_ORIGIN'
        )
        or upper(trim(coalesce(s.current_status, ''))) like '%RTO%'
        or upper(trim(coalesce(s.current_status, ''))) like '%RETURNED TO ORIGIN%'
        or upper(trim(coalesce(s.current_status, ''))) like '%RETURNING TO ORIGIN%'
      ) as is_rto
    from public.shopify s
    where s.created_at >= (p_start_date::timestamp at time zone 'Asia/Kolkata')
      and s.created_at < ((p_end_date + 1)::timestamp at time zone 'Asia/Kolkata')
      and coalesce(trim(s.name), '') !~* '^EX-'
      and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
  ) base
  order by order_key, updated_at desc nulls last, created_at desc nulls last, auto_id desc
),
excluded_null_customer as (
  select count(*)::int as excluded_null_customer_orders
  from range_customer_orders rco
  where rco.customer_id is null
),
active_customers as (
  select distinct rco.customer_id
  from range_customer_orders rco
  where rco.customer_id is not null
),
prior_customer_history as (
  -- Returning means the customer had any earlier placed Shopify order before the selected range.
  select ac.customer_id
  from active_customers ac
  where exists (
    select 1
    from public.shopify s
    where s.customer_id = ac.customer_id
      and s.created_at < (p_start_date::timestamp at time zone 'Asia/Kolkata')
      and coalesce(trim(s.name), '') !~* '^EX-'
      and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
  )
),
customers_needing_fallback as (
  select ac.customer_id
  from active_customers ac
  left join public.shopify_customers sc
    on sc.customer_id = ac.customer_id
  where sc.customer_id is null
     or (coalesce(sc.orders_count, 0) <= 0 and sc.average_order_value <= 0)
),
lifetime_customer_orders_fallback as (
  -- Keep this order-shaping logic byte-identical with range_customer_orders.
  select distinct on (order_key)
    order_key,
    customer_id,
    synced_at,
    order_total,
    is_cancelled,
    is_rto
  from (
    select
      coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
      s.customer_id,
      s.created_at,
      s.updated_at,
      s.auto_id,
      s.synced_at,
      coalesce(nullif(trim(s.total::text), ''), '0')::numeric(14, 2) as order_total,
      (
        s.cancelled_at is not null
        and trim(coalesce(s.cancelled_at::text, '')) <> ''
      ) as is_cancelled,
      (
        upper(trim(coalesce(s.current_status, ''))) in (
          'RTO',
          'RTO IN TRANSIT',
          'RTO_IN_TRANSIT',
          'RTO DELIVERED',
          'RTO_DELIVERED',
          'RTO ACKNOWLEDGED',
          'RTO_ACKNOWLEDGED',
          'RTO NDR',
          'RTO_NDR',
          'RETURNED',
          'RETURNED TO ORIGIN',
          'RETURNED_TO_ORIGIN',
          'RETURNING TO ORIGIN',
          'RETURNING_TO_ORIGIN'
        )
        or upper(trim(coalesce(s.current_status, ''))) like '%RTO%'
        or upper(trim(coalesce(s.current_status, ''))) like '%RETURNED TO ORIGIN%'
        or upper(trim(coalesce(s.current_status, ''))) like '%RETURNING TO ORIGIN%'
      ) as is_rto
    from public.shopify s
    join customers_needing_fallback cnf
      on cnf.customer_id = s.customer_id
    where coalesce(trim(s.name), '') !~* '^EX-'
      and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
  ) base
  order by order_key, updated_at desc nulls last, created_at desc nulls last, auto_id desc
),
customer_lifetime_fallback as (
  select
    lco.customer_id,
    count(*)::int as lifetime_orders,
    count(*) filter (where not lco.is_cancelled and not lco.is_rto)::int as lifetime_revenue_orders,
    coalesce(sum(lco.order_total) filter (where not lco.is_cancelled and not lco.is_rto), 0)::numeric(14, 2) as lifetime_revenue
  from lifetime_customer_orders_fallback lco
  group by lco.customer_id
),
customer_lifetime as (
  select
    ac.customer_id,
    coalesce(
      nullif(sc.orders_count, 0),
      case
        when sc.average_order_value > 0
          then round(sc.total_spent / sc.average_order_value)::int
        else null
      end,
      cf.lifetime_orders,
      0
    ) as lifetime_orders,
    coalesce(
      cf.lifetime_revenue_orders,
      0
    ) as lifetime_revenue_orders,
    coalesce(sc.total_spent, cf.lifetime_revenue, 0)::numeric(14, 2) as lifetime_revenue
  from active_customers ac
  left join public.shopify_customers sc
    on sc.customer_id = ac.customer_id
  left join customer_lifetime_fallback cf
    on cf.customer_id = ac.customer_id
),
range_activity as (
  select
    rco.customer_id,
    count(*)::int as range_orders,
    count(*) filter (where not rco.is_cancelled and not rco.is_rto)::int as range_revenue_orders,
    coalesce(sum(rco.order_total) filter (where not rco.is_cancelled and not rco.is_rto), 0)::numeric(14, 2) as range_revenue
  from range_customer_orders rco
  where rco.customer_id is not null
  group by rco.customer_id
),
classified as (
  select
    ra.customer_id,
    cl.lifetime_orders,
    cl.lifetime_revenue_orders,
    cl.lifetime_revenue,
    ra.range_orders,
    ra.range_revenue_orders,
    ra.range_revenue,
    (pch.customer_id is null) as is_new,
    (pch.customer_id is not null) as is_returning,
    (cl.lifetime_orders >= 2) as is_repeat_lifetime
  from range_activity ra
  join customer_lifetime cl
    on cl.customer_id = ra.customer_id
  left join prior_customer_history pch
    on pch.customer_id = ra.customer_id
),
summary as (
  select
    count(*)::int as total_customers,
    (count(*) filter (where c.is_new))::int as new_customers,
    (count(*) filter (where c.is_returning))::int as returning_customers,
    (count(*) filter (where c.is_repeat_lifetime))::int as repeat_lifetime_customers,
    coalesce(sum(c.range_orders), 0)::int as range_orders,
    coalesce(sum(c.range_revenue_orders), 0)::int as range_revenue_orders,
    coalesce(sum(c.range_revenue), 0)::numeric(14, 2) as range_revenue,
    coalesce(sum(c.lifetime_revenue_orders), 0)::int as active_lifetime_revenue_orders,
    coalesce(sum(c.lifetime_revenue), 0)::numeric(14, 2) as active_lifetime_revenue,
    coalesce(sum(c.range_orders) filter (where c.is_new), 0)::int as new_orders,
    coalesce(sum(c.range_orders) filter (where c.is_returning), 0)::int as returning_orders,
    coalesce(sum(c.range_revenue) filter (where c.is_new), 0)::numeric(14, 2) as new_revenue,
    coalesce(sum(c.range_revenue) filter (where c.is_returning), 0)::numeric(14, 2) as returning_revenue
  from classified c
),
alltime as (
  select
    (select count(*)::int from customer_lifetime) as all_time_customers,
    (select coalesce(sum(cl.lifetime_revenue), 0)::numeric(14, 2) from customer_lifetime cl) as all_time_revenue,
    (select max(rco.synced_at) from range_customer_orders rco) as last_refreshed_at
),
new_vs_returning_json as (
  select jsonb_build_array(
    jsonb_build_object(
      'segment', 'New',
      'customers', s.new_customers,
      'orders', s.new_orders,
      'revenue', s.new_revenue
    ),
    jsonb_build_object(
      'segment', 'Returning',
      'customers', s.returning_customers,
      'orders', s.returning_orders,
      'revenue', s.returning_revenue
    )
  ) as value
  from summary s
)
select jsonb_build_object(
  'dateRange', jsonb_build_object(
    'startDate', p.start_date,
    'endDate', p.end_date,
    'appliedTimezone', p.applied_timezone,
    'lastRefreshedAt', coalesce(a.last_refreshed_at, p.fallback_last_refreshed_at)
  ),
  'totals', jsonb_build_object(
    'totalCustomers', s.total_customers,
    'newCustomers', s.new_customers,
    'returningCustomers', s.returning_customers,
    'repeatRatePct', round((s.returning_customers::numeric * 100) / nullif(s.total_customers::numeric, 0), 2),
    'repeatLifetimeCustomers', s.repeat_lifetime_customers,
    'repeatLifetimePct', round((s.repeat_lifetime_customers::numeric * 100) / nullif(s.total_customers::numeric, 0), 2),
    'avgOrderValue', round(s.range_revenue / nullif(s.range_revenue_orders::numeric, 0), 2)
  ),
  'rawAggregates', jsonb_build_object(
    'rangeOrders', s.range_orders,
    'rangeRevenue', s.range_revenue,
    'activeLifetimeRevenue', s.active_lifetime_revenue,
    'allTimeCustomers', a.all_time_customers,
    'allTimeRevenue', a.all_time_revenue,
    'excludedNullCustomerOrders', enc.excluded_null_customer_orders
  ),
  'newVsReturning', nvr.value,
  'reconciliation', jsonb_build_object(
    'newPlusReturningMatches', (s.new_customers + s.returning_customers) = s.total_customers,
    'segmentOrdersMatch', (s.new_orders + s.returning_orders) = s.range_orders
  )
)
from params p
cross join summary s
cross join alltime a
cross join excluded_null_customer enc
cross join new_vs_returning_json nvr;
$$;

revoke all on function public.get_founder_customers_dashboard(date, date) from public;
revoke all on function public.get_founder_customers_dashboard(date, date) from anon;
revoke all on function public.get_founder_customers_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_customers_dashboard(date, date) to service_role;
