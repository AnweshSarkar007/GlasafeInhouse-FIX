drop function if exists public.get_founder_customers_dashboard(date, date);

drop index if exists public.idx_report_order_facts_founder_customers;
drop index if exists public.idx_shopify_founder_customers_range_lookup;
drop index if exists public.idx_shopify_founder_customers_customer_lookup;
drop index if exists public.idx_shopify_founder_customers_email_lookup;
drop index if exists public.idx_shopify_customers_email_normalized;

create index if not exists idx_shopify_founder_customers_range_lookup
  on public.shopify (created_at);

create index if not exists idx_shopify_founder_customers_email_lookup
  on public.shopify ((lower(trim(email))))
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
range_customer_orders as (
  -- Keep this order-shaping logic byte-identical with lifetime_identity_order_rows.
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
    where s.created_at >= (p_start_date::timestamp at time zone 'Asia/Kolkata')
      and s.created_at < ((p_end_date + 1)::timestamp at time zone 'Asia/Kolkata')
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
active_identities as (
  select distinct
    ror.identity_key,
    ror.resolved_customer_id,
    ror.normalized_email
  from classified_range_scope ror
),
lifetime_identity_order_rows as (
  -- Keep this order-shaping logic byte-identical with range_customer_orders.
  select
    ai.identity_key,
    coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
    s.created_at,
    s.updated_at,
    s.auto_id,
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
  from active_identities ai
  join public.shopify s
    on ai.resolved_customer_id is not null
   and s.customer_id = ai.resolved_customer_id
  where coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null

  union all

  select
    ai.identity_key,
    coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
    s.created_at,
    s.updated_at,
    s.auto_id,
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
  from active_identities ai
  join public.shopify s
    on ai.normalized_email is not null
   and lower(trim(coalesce(s.email, ''))) = ai.normalized_email
   and trim(coalesce(s.email, '')) <> ''
  where coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
),
lifetime_identity_orders as (
  select distinct on (identity_key, order_key)
    identity_key,
    order_key,
    created_at,
    order_total,
    is_cancelled,
    is_rto
  from lifetime_identity_order_rows
  order by identity_key, order_key, updated_at desc nulls last, created_at desc nulls last, auto_id desc
),
lifetime_ranked as (
  select
    lio.identity_key,
    lio.order_key,
    lio.created_at,
    lio.order_total,
    lio.is_cancelled,
    lio.is_rto,
    row_number() over (
      partition by lio.identity_key
      order by lio.created_at asc nulls last, lio.order_key asc
    )::int as lifetime_order_number
  from lifetime_identity_orders lio
),
lifetime_summary as (
  select
    lr.identity_key,
    count(*)::int as lifetime_orders,
    count(*) filter (where not lr.is_cancelled and not lr.is_rto)::int as lifetime_revenue_orders,
    coalesce(sum(lr.order_total) filter (where not lr.is_cancelled and not lr.is_rto), 0)::numeric(14, 2) as lifetime_revenue
  from lifetime_ranked lr
  group by lr.identity_key
),
classified_orders as (
  select
    crs.identity_key,
    crs.order_key,
    crs.order_total,
    crs.is_cancelled,
    crs.is_rto,
    lr.lifetime_order_number,
    coalesce(ls.lifetime_orders, 0) as lifetime_orders,
    coalesce(ls.lifetime_revenue_orders, 0) as lifetime_revenue_orders,
    coalesce(ls.lifetime_revenue, 0)::numeric(14, 2) as lifetime_revenue,
    (lr.lifetime_order_number = 1) as is_new_order,
    (lr.lifetime_order_number >= 2) as is_returning_order,
    (coalesce(ls.lifetime_orders, 0) >= 2) as is_repeat_lifetime
  from classified_range_scope crs
  join lifetime_ranked lr
    on lr.identity_key = crs.identity_key
   and lr.order_key = crs.order_key
  left join lifetime_summary ls
    on ls.identity_key = crs.identity_key
),
active_identity_lifetime as (
  select
    ai.identity_key,
    coalesce(ls.lifetime_orders, 0) as lifetime_orders,
    coalesce(ls.lifetime_revenue_orders, 0) as lifetime_revenue_orders,
    coalesce(ls.lifetime_revenue, 0)::numeric(14, 2) as lifetime_revenue
  from active_identities ai
  left join lifetime_summary ls
    on ls.identity_key = ai.identity_key
),
customer_segments as (
  select
    co.identity_key,
    min(co.lifetime_order_number)::int as first_range_lifetime_order_number,
    bool_or(co.is_repeat_lifetime) as is_repeat_lifetime
  from classified_orders co
  group by co.identity_key
),
summary as (
  select
    (select count(*)::int from customer_segments cs) as total_customers,
    (select count(*)::int from customer_segments cs where cs.first_range_lifetime_order_number = 1) as new_customers,
    (select count(*)::int from customer_segments cs where cs.first_range_lifetime_order_number >= 2) as returning_customers,
    (select count(*)::int from customer_segments cs where cs.is_repeat_lifetime) as repeat_lifetime_customers,
    count(*)::int as range_orders,
    count(*) filter (where not co.is_cancelled and not co.is_rto)::int as range_revenue_orders,
    coalesce(sum(co.order_total) filter (where not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as range_revenue,
    count(*) filter (where co.is_new_order)::int as new_orders,
    count(*) filter (where co.is_returning_order)::int as returning_orders,
    coalesce(sum(co.order_total) filter (where co.is_new_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as new_revenue,
    coalesce(sum(co.order_total) filter (where co.is_returning_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as returning_revenue
  from classified_orders co
),
active_lifetime_totals as (
  select
    coalesce(sum(ail.lifetime_revenue_orders), 0)::int as active_lifetime_revenue_orders,
    coalesce(sum(ail.lifetime_revenue), 0)::numeric(14, 2) as active_lifetime_revenue
  from active_identity_lifetime ail
),
alltime as (
  select
    (select count(*)::int from active_identities) as all_time_customers,
    (select coalesce(sum(ls.lifetime_revenue), 0)::numeric(14, 2) from lifetime_summary ls) as all_time_revenue,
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
    'repeatRatePct', round((s.returning_orders::numeric * 100) / nullif(s.range_orders::numeric, 0), 2),
    'repeatLifetimeCustomers', s.repeat_lifetime_customers,
    'repeatLifetimePct', round((s.repeat_lifetime_customers::numeric * 100) / nullif(s.total_customers::numeric, 0), 2),
    'avgOrderValue', round(s.range_revenue / nullif(s.range_revenue_orders::numeric, 0), 2)
  ),
  'rawAggregates', jsonb_build_object(
    'rangeOrders', s.range_orders,
    'rangeRevenue', s.range_revenue,
    'activeLifetimeRevenue', alt.active_lifetime_revenue,
    'allTimeCustomers', a.all_time_customers,
    'allTimeRevenue', a.all_time_revenue,
    'excludedUnknownIdentityOrders', eui.excluded_unknown_identity_orders
  ),
  'newVsReturning', nvr.value,
  'reconciliation', jsonb_build_object(
    'newPlusReturningMatches', (s.new_customers + s.returning_customers) = s.total_customers,
    'segmentOrdersMatch', (s.new_orders + s.returning_orders) = s.range_orders,
    'customerSegmentsCanOverlap', false
  )
)
from params p
cross join summary s
cross join active_lifetime_totals alt
cross join alltime a
cross join excluded_unknown_identity eui
cross join new_vs_returning_json nvr;
$$;

revoke all on function public.get_founder_customers_dashboard(date, date) from public;
revoke all on function public.get_founder_customers_dashboard(date, date) from anon;
revoke all on function public.get_founder_customers_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_customers_dashboard(date, date) to service_role;
