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
  on public.shopify (
    customer_id,
    created_at,
    (coalesce(nullif(trim(order_id_clean), ''), replace(replace(name, '#', ''), ' ', '')))
  )
  where customer_id is not null;

create index if not exists idx_shopify_founder_customers_email_created_lookup
  on public.shopify (
    (lower(trim(email))),
    created_at,
    (coalesce(nullif(trim(order_id_clean), ''), replace(replace(name, '#', ''), ' ', '')))
  )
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
selected_customer_ids as (
  select distinct resolved_customer_id as customer_id
  from classified_range_scope
  where resolved_customer_id is not null
),
selected_emails as (
  select distinct normalized_email
  from classified_range_scope
  where resolved_customer_id is null
    and normalized_email is not null
),
history_orders as (
  select
    s.customer_id,
    coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
    s.created_at
  from public.shopify s
  join selected_customer_ids sci
    on sci.customer_id = s.customer_id
  where s.customer_id is not null
    and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
),
customer_history_stats as (
  select
    customer_id,
    order_key,
    min(created_at) as first_created_at,
    count(*)::int as order_count
  from history_orders
  group by customer_id, order_key
),
customer_first_order as (
  select distinct on (customer_id)
    customer_id,
    first_created_at,
    order_key as first_order_key
  from customer_history_stats
  order by customer_id, first_created_at asc, order_key asc
),
customer_repeat_stats as (
  select
    customer_id,
    sum(case when order_count > 1 then 1 else 0 end) > 0 as is_repeat_lifetime
  from customer_history_stats
  group by customer_id
),
email_history_orders as (
  select
    lower(trim(coalesce(s.email, ''))) as normalized_email,
    coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
    s.created_at
  from public.shopify s
  join selected_emails se
    on lower(trim(coalesce(s.email, ''))) = se.normalized_email
  where nullif(trim(coalesce(s.email, '')), '') is not null
    and coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) is not null
),
email_history_stats as (
  select
    normalized_email,
    order_key,
    min(created_at) as first_created_at,
    count(*)::int as order_count
  from email_history_orders
  group by normalized_email, order_key
),
email_first_order as (
  select distinct on (normalized_email)
    normalized_email,
    first_created_at,
    order_key as first_order_key
  from email_history_stats
  order by normalized_email, first_created_at asc, order_key asc
),
email_repeat_stats as (
  select
    normalized_email,
    sum(case when order_count > 1 then 1 else 0 end) > 0 as is_repeat_lifetime
  from email_history_stats
  group by normalized_email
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
      when crs.resolved_customer_id is not null then case
        when cfo.first_created_at is null then false
        else (crs.created_at, crs.order_key) > (cfo.first_created_at, cfo.first_order_key)
      end
      when crs.normalized_email is not null then case
        when efo.first_created_at is null then false
        else (crs.created_at, crs.order_key) > (efo.first_created_at, efo.first_order_key)
      end
      else false
    end as is_returning_order,
    coalesce(crs_repeat.is_repeat_lifetime, e_repeat.is_repeat_lifetime, false) as is_repeat_lifetime
  from classified_range_scope crs
  left join customer_first_order cfo
    on crs.resolved_customer_id is not null
   and cfo.customer_id = crs.resolved_customer_id
  left join customer_repeat_stats crs_repeat
    on crs.resolved_customer_id is not null
   and crs_repeat.customer_id = crs.resolved_customer_id
  left join email_first_order efo
    on crs.resolved_customer_id is null
   and crs.normalized_email is not null
   and efo.normalized_email = crs.normalized_email
  left join email_repeat_stats e_repeat
    on crs.resolved_customer_id is null
   and crs.normalized_email is not null
   and e_repeat.normalized_email = crs.normalized_email
),
summary as (
  select
    count(distinct co.identity_key)::int as total_customers,
    count(distinct co.identity_key) filter (where not co.is_returning_order)::int as new_customers,
    count(distinct co.identity_key) filter (where co.is_returning_order)::int as returning_customers,
    count(distinct co.identity_key) filter (where co.is_repeat_lifetime)::int as repeat_lifetime_customers,
    count(*)::int as range_orders,
    coalesce(sum(co.order_total) filter (where not co.is_cancelled), 0)::numeric(14, 2) as range_revenue,
    count(*) filter (where not co.is_returning_order)::int as new_orders,
    count(*) filter (where co.is_returning_order)::int as returning_orders,
    coalesce(sum(co.order_total) filter (where not co.is_returning_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as new_revenue,
    coalesce(sum(co.order_total) filter (where co.is_returning_order and not co.is_cancelled and not co.is_rto), 0)::numeric(14, 2) as returning_revenue
  from classified_orders co
),
aov_metrics as (
  select
    count(*) filter (
      where coalesce(f.current_is_delivered, false)
        and not coalesce(f.current_is_cancelled, false)
        and not coalesce(f.current_is_rto, false)
    )::int as delivered_orders,
    coalesce(sum(coalesce(f.order_total, 0)) filter (
      where coalesce(f.current_is_delivered, false)
        and not coalesce(f.current_is_cancelled, false)
        and not coalesce(f.current_is_rto, false)
    ), 0)::numeric(14, 2) as delivered_sales
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist between p.start_date and p.end_date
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
    'avgOrderValue', round(am.delivered_sales / nullif(am.delivered_orders::numeric, 0), 2)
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
cross join aov_metrics am
cross join alltime a
cross join excluded_unknown_identity eui
cross join new_vs_returning_json nvr;
$$;

revoke all on function public.get_founder_customers_dashboard(date, date) from public;
revoke all on function public.get_founder_customers_dashboard(date, date) from anon;
revoke all on function public.get_founder_customers_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_customers_dashboard(date, date) to service_role;
