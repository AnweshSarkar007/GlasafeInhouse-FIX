drop function if exists public.get_founder_customers_dashboard(date, date);

drop index if exists public.idx_report_order_facts_founder_customers;
drop index if exists public.idx_shopify_founder_customers_range_lookup;
drop index if exists public.idx_shopify_founder_customers_customer_lookup;
drop index if exists public.idx_shopify_founder_customers_customer_created_lookup;
drop index if exists public.idx_shopify_founder_customers_email_lookup;
drop index if exists public.idx_shopify_founder_customers_email_created_lookup;
drop index if exists public.idx_shopify_customers_email_normalized;

create index if not exists idx_shopify_founder_customers_range_lookup
  on public.shopify (created_at);

create index if not exists idx_shopify_founder_customers_customer_created_lookup
  on public.shopify (customer_id, created_at)
  where customer_id is not null;

create index if not exists idx_shopify_founder_customers_email_created_lookup
  on public.shopify ((lower(trim(email))), created_at)
  where nullif(trim(coalesce(email, '')), '') is not null;

create index if not exists idx_shopify_customers_email_normalized
  on public.shopify_customers ((lower(trim(email))))
  where nullif(trim(coalesce(email, '')), '') is not null;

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
ist_bounds as (
  select
    (p.start_date::timestamp at time zone 'Asia/Kolkata') as ts_start,
    ((p.end_date + 1)::timestamp at time zone 'Asia/Kolkata') as ts_end_exclusive
  from params p
),
range_customer_orders as (
  select distinct on (order_key)
    order_key,
    created_at,
    customer_id,
    normalized_email,
    synced_at,
    order_total,
    is_cancelled,
    is_rto
  from (
    select
      coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
      s.created_at,
      s.customer_id,
      nullif(lower(trim(coalesce(s.email, ''))), '') as normalized_email,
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
    cross join ist_bounds b
    where s.created_at >= b.ts_start
      and s.created_at < b.ts_end_exclusive
      and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
  ) base
  order by order_key, updated_at desc nulls last, created_at desc nulls last, auto_id desc
),
range_orders_resolved as (
  select
    rco.order_key,
    rco.created_at,
    rco.customer_id,
    coalesce(rco.customer_id, sc_match.customer_id) as resolved_customer_id,
    rco.normalized_email,
    coalesce(
      'CID:' || coalesce(rco.customer_id, sc_match.customer_id)::text,
      case
        when rco.normalized_email is not null then 'EMAIL:' || rco.normalized_email
        else null
      end
    ) as identity_key,
    rco.synced_at,
    rco.order_total,
    rco.is_cancelled,
    rco.is_rto
  from range_customer_orders rco
  left join lateral (
    select sc.customer_id
    from public.shopify_customers sc
    where rco.customer_id is null
      and rco.normalized_email is not null
      and lower(trim(coalesce(sc.email, ''))) = rco.normalized_email
      and trim(coalesce(sc.email, '')) <> ''
    order by sc.customer_id asc
    limit 1
  ) sc_match on true
),
excluded_unknown_identity as (
  select count(*)::int as excluded_unknown_identity_orders
  from range_orders_resolved ror
  where ror.identity_key is null
),
classified_range_scope as (
  select *
  from range_orders_resolved ror
  where ror.identity_key is not null
),
classified_orders as (
  select
    crs.identity_key,
    crs.order_key,
    crs.created_at,
    crs.order_total,
    crs.is_cancelled,
    crs.is_rto,
    case
      when crs.resolved_customer_id is not null then exists (
        select 1
        from public.shopify s
        where s.customer_id = crs.resolved_customer_id
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) <> crs.order_key
          and (
            s.created_at < crs.created_at
            or (
              s.created_at = crs.created_at
              and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) < crs.order_key
            )
          )
      )
      when crs.normalized_email is not null then exists (
        select 1
        from public.shopify s
        where lower(trim(coalesce(s.email, ''))) = crs.normalized_email
          and trim(coalesce(s.email, '')) <> ''
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) <> crs.order_key
          and (
            s.created_at < crs.created_at
            or (
              s.created_at = crs.created_at
              and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) < crs.order_key
            )
          )
      )
      else false
    end as is_returning_order,
    case
      when crs.resolved_customer_id is not null then exists (
        select 1
        from public.shopify s
        where s.customer_id = crs.resolved_customer_id
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) <> crs.order_key
      )
      when crs.normalized_email is not null then exists (
        select 1
        from public.shopify s
        where lower(trim(coalesce(s.email, ''))) = crs.normalized_email
          and trim(coalesce(s.email, '')) <> ''
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
          and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) <> crs.order_key
      )
      else false
    end as is_repeat_lifetime
  from classified_range_scope crs
),
summary as (
  select
    count(distinct co.identity_key)::int as total_customers,
    count(distinct co.identity_key) filter (where not co.is_returning_order)::int as new_customers,
    count(distinct co.identity_key) filter (where co.is_returning_order)::int as returning_customers,
    count(distinct co.identity_key) filter (where co.is_repeat_lifetime)::int as repeat_lifetime_customers,
    count(*)::int as range_orders,
    count(*) filter (where not co.is_cancelled and not co.is_rto)::int as range_revenue_orders,
    coalesce(sum(co.order_total) filter (where not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as range_revenue,
    count(*) filter (where not co.is_returning_order)::int as new_orders,
    count(*) filter (where co.is_returning_order)::int as returning_orders,
    coalesce(sum(co.order_total) filter (where not co.is_returning_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as new_revenue,
    coalesce(sum(co.order_total) filter (where co.is_returning_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as returning_revenue
  from classified_orders co
),
alltime as (
  select
    max(rco.synced_at) as last_refreshed_at
  from range_customer_orders rco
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
    'repeatRatePct', round((s.returning_orders::numeric * 100) / nullif(s.range_orders::numeric, 0), 2),
    'repeatLifetimeCustomers', s.repeat_lifetime_customers,
    'repeatLifetimePct', round((s.repeat_lifetime_customers::numeric * 100) / nullif(s.total_customers::numeric, 0), 2),
    'avgOrderValue', round(s.range_revenue / nullif(s.range_revenue_orders::numeric, 0), 2)
  ),
  'rawAggregates', jsonb_build_object(
    'rangeOrders', s.range_orders,
    'rangeRevenue', s.range_revenue,
    'activeLifetimeRevenue', null,
    'allTimeCustomers', null,
    'allTimeRevenue', null,
    'excludedUnknownIdentityOrders', eui.excluded_unknown_identity_orders
  ),
  'newVsReturning', nvr.value,
  'reconciliation', jsonb_build_object(
    'newPlusReturningMatches', null,
    'segmentOrdersMatch', (s.new_orders + s.returning_orders) = s.range_orders,
    'customerSegmentsCanOverlap', true
  )
)
from params p
cross join summary s
cross join alltime a
cross join excluded_unknown_identity eui
cross join new_vs_returning_json nvr;
$$;

revoke all on function public.get_founder_customers_dashboard(date, date) from public;
revoke all on function public.get_founder_customers_dashboard(date, date) from anon;
revoke all on function public.get_founder_customers_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_customers_dashboard(date, date) to service_role;
