create or replace function public.get_abc_team_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL'
)
returns jsonb
language sql
stable
security definer
as $$
with params as (
  select
    p_from_date as from_date,
    p_to_date as to_date,
    upper(trim(coalesce(p_agent_mode, 'ALL'))) as agent_mode,
    p_agent_user_id as agent_user_id
),
employee_tags as (
  select
    eu.id,
    eu.employee_name,
    public.agent_tag_from_name('ABC_', eu.employee_name) as base_tag
  from public.employee_users eu
  where eu.is_active = true
    and nullif(trim(coalesce(eu.employee_name, '')), '') is not null
),
active_targets as (
  select et.*
  from employee_tags et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
shopify_agg as (
  select distinct on (replace(s.name, '#', ''))
    replace(s.name, '#', '') as order_id_clean,
    s.tags,
    s.payment_method
  from public.shopify s
  where nullif(trim(coalesce(s.name, '')), '') is not null
  order by
    replace(s.name, '#', ''),
    s.updated_at desc nulls last,
    s.created_at desc nulls last,
    s.auto_id desc
),
base_orders as (
  select
    mo.order_id_clean,
    mo.order_id as shopify_order_id,
    mo.order_date,
    mo.order_total::numeric(12,2) as order_total,
    mo.payment_method as master_payment_method,
    mo.shopify_status,
    mo.cancelled_at,
    mo.current_status,
    sa.tags,
    upper(trim(coalesce(sa.payment_method, mo.payment_method, ''))) as payment_bucket,
    case
      when mo.cancelled_at is not null
        and trim(coalesce(mo.cancelled_at::text, '')) <> ''
        and upper(trim(coalesce(mo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(mo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      else 'Delivered'
    end as final_status
  from public.master_orders mo
  left join shopify_agg sa
    on sa.order_id_clean = mo.order_id_clean
  cross join params p
  where mo.order_date::timestamptz::date between p.from_date and p.to_date
    and exists (
      select 1
      from active_targets t
      where coalesce(sa.tags, '') ilike '%' || t.base_tag || '%'
    )
),
bucketed_orders as (
  select
    bo.*,
    case
      when bo.payment_bucket = 'COD' then 'COD'
      else 'PREPAID'
    end as payment_group
  from base_orders bo
),
summary as (
  select
    count(*)::int as total_orders,
    coalesce(sum(order_total), 0)::numeric(12,2) as total_value,
    count(*) filter (where payment_group = 'COD')::int as cod_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)::numeric(12,2) as cod_total_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'Cancelled')::int as cod_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'Cancelled'), 0)::numeric(12,2) as cod_cancelled_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'RTO')::int as cod_rto,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'RTO'), 0)::numeric(12,2) as cod_rto_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'Delivered')::int as cod_net_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'Delivered'), 0)::numeric(12,2) as cod_net_value,
    count(*) filter (where payment_group = 'PREPAID')::int as prepaid_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)::numeric(12,2) as prepaid_total_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'Cancelled')::int as prepaid_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'Cancelled'), 0)::numeric(12,2) as prepaid_cancelled_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'RTO')::int as prepaid_rto,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'RTO'), 0)::numeric(12,2) as prepaid_rto_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'Delivered')::int as prepaid_net_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'Delivered'), 0)::numeric(12,2) as prepaid_net_value,
    count(*) filter (where final_status = 'Cancelled')::int as total_cancelled,
    coalesce(sum(order_total) filter (where final_status = 'Cancelled'), 0)::numeric(12,2) as total_cancelled_value,
    count(*) filter (where final_status = 'RTO')::int as total_rto,
    coalesce(sum(order_total) filter (where final_status = 'RTO'), 0)::numeric(12,2) as total_rto_value,
    count(*) filter (where final_status = 'Delivered')::int as total_net_orders,
    coalesce(sum(order_total) filter (where final_status = 'Delivered'), 0)::numeric(12,2) as total_net_value,
    round(
      count(*) filter (where final_status = 'RTO')::numeric * 100
      / nullif(count(*)::numeric, 0),
      2
    ) as total_rto_pct,
    round(
      count(*) filter (where payment_group = 'COD' and final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'COD')::numeric, 0),
      2
    ) as cod_rto_pct,
    round(
      count(*) filter (where payment_group = 'PREPAID' and final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'PREPAID')::numeric, 0),
      2
    ) as prepaid_rto_pct
  from bucketed_orders
),
daily as (
  select
    bo.order_date::timestamptz::date as day,
    count(*)::int as total_orders,
    coalesce(sum(order_total), 0)::numeric(12,2) as total_value,
    count(*) filter (where payment_group = 'COD')::int as cod_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)::numeric(12,2) as cod_total_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'Cancelled')::int as cod_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'Cancelled'), 0)::numeric(12,2) as cod_cancelled_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'RTO')::int as cod_rto,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'RTO'), 0)::numeric(12,2) as cod_rto_value,
    count(*) filter (where payment_group = 'COD' and final_status = 'Delivered')::int as cod_net_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and final_status = 'Delivered'), 0)::numeric(12,2) as cod_net_value,
    count(*) filter (where payment_group = 'PREPAID')::int as prepaid_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)::numeric(12,2) as prepaid_total_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'Cancelled')::int as prepaid_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'Cancelled'), 0)::numeric(12,2) as prepaid_cancelled_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'RTO')::int as prepaid_rto,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'RTO'), 0)::numeric(12,2) as prepaid_rto_value,
    count(*) filter (where payment_group = 'PREPAID' and final_status = 'Delivered')::int as prepaid_net_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and final_status = 'Delivered'), 0)::numeric(12,2) as prepaid_net_value,
    count(*) filter (where final_status = 'Cancelled')::int as total_cancelled,
    coalesce(sum(order_total) filter (where final_status = 'Cancelled'), 0)::numeric(12,2) as total_cancelled_value,
    count(*) filter (where final_status = 'RTO')::int as total_rto,
    coalesce(sum(order_total) filter (where final_status = 'RTO'), 0)::numeric(12,2) as total_rto_value,
    count(*) filter (where final_status = 'Delivered')::int as total_net_orders,
    coalesce(sum(order_total) filter (where final_status = 'Delivered'), 0)::numeric(12,2) as total_net_value,
    round(
      count(*) filter (where final_status = 'RTO')::numeric * 100
      / nullif(count(*)::numeric, 0),
      2
    ) as total_rto_pct,
    round(
      count(*) filter (where payment_group = 'COD' and final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'COD')::numeric, 0),
      2
    ) as cod_rto_pct,
    round(
      count(*) filter (where payment_group = 'PREPAID' and final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'PREPAID')::numeric, 0),
      2
    ) as prepaid_rto_pct
  from bucketed_orders bo
  group by bo.order_date::timestamptz::date
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalOrders', coalesce((select total_orders from summary), 0),
    'totalValue', coalesce((select total_value from summary), 0),
    'codOrders', coalesce((select cod_orders from summary), 0),
    'codTotalValue', coalesce((select cod_total_value from summary), 0),
    'codCancelled', coalesce((select cod_cancelled from summary), 0),
    'codCancelledValue', coalesce((select cod_cancelled_value from summary), 0),
    'codRto', coalesce((select cod_rto from summary), 0),
    'codRtoValue', coalesce((select cod_rto_value from summary), 0),
    'codNetOrders', coalesce((select cod_net_orders from summary), 0),
    'codNetValue', coalesce((select cod_net_value from summary), 0),
    'prepaidOrders', coalesce((select prepaid_orders from summary), 0),
    'prepaidTotalValue', coalesce((select prepaid_total_value from summary), 0),
    'prepaidCancelled', coalesce((select prepaid_cancelled from summary), 0),
    'prepaidCancelledValue', coalesce((select prepaid_cancelled_value from summary), 0),
    'prepaidRto', coalesce((select prepaid_rto from summary), 0),
    'prepaidRtoValue', coalesce((select prepaid_rto_value from summary), 0),
    'prepaidNetOrders', coalesce((select prepaid_net_orders from summary), 0),
    'prepaidNetValue', coalesce((select prepaid_net_value from summary), 0),
    'totalCancelled', coalesce((select total_cancelled from summary), 0),
    'totalCancelledValue', coalesce((select total_cancelled_value from summary), 0),
    'totalRto', coalesce((select total_rto from summary), 0),
    'totalRtoValue', coalesce((select total_rto_value from summary), 0),
    'totalRtoPct', coalesce((select total_rto_pct from summary), 0),
    'totalNetOrders', coalesce((select total_net_orders from summary), 0),
    'totalNetValue', coalesce((select total_net_value from summary), 0),
    'codRtoPct', coalesce((select cod_rto_pct from summary), 0),
    'prepaidRtoPct', coalesce((select prepaid_rto_pct from summary), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'totalOrders', coalesce(d.total_orders, 0),
        'totalValue', coalesce(d.total_value, 0),
        'codOrders', coalesce(d.cod_orders, 0),
        'codTotalValue', coalesce(d.cod_total_value, 0),
        'codCancelled', coalesce(d.cod_cancelled, 0),
        'codCancelledValue', coalesce(d.cod_cancelled_value, 0),
        'codRto', coalesce(d.cod_rto, 0),
        'codRtoValue', coalesce(d.cod_rto_value, 0),
        'codNetOrders', coalesce(d.cod_net_orders, 0),
        'codNetValue', coalesce(d.cod_net_value, 0),
        'prepaidOrders', coalesce(d.prepaid_orders, 0),
        'prepaidTotalValue', coalesce(d.prepaid_total_value, 0),
        'prepaidCancelled', coalesce(d.prepaid_cancelled, 0),
        'prepaidCancelledValue', coalesce(d.prepaid_cancelled_value, 0),
        'prepaidRto', coalesce(d.prepaid_rto, 0),
        'prepaidRtoValue', coalesce(d.prepaid_rto_value, 0),
        'prepaidNetOrders', coalesce(d.prepaid_net_orders, 0),
        'prepaidNetValue', coalesce(d.prepaid_net_value, 0),
        'totalCancelled', coalesce(d.total_cancelled, 0),
        'totalCancelledValue', coalesce(d.total_cancelled_value, 0),
        'totalRto', coalesce(d.total_rto, 0),
        'totalRtoValue', coalesce(d.total_rto_value, 0),
        'totalRtoPct', coalesce(d.total_rto_pct, 0),
        'totalNetOrders', coalesce(d.total_net_orders, 0),
        'totalNetValue', coalesce(d.total_net_value, 0),
        'codRtoPct', coalesce(d.cod_rto_pct, 0),
        'prepaidRtoPct', coalesce(d.prepaid_rto_pct, 0)
      )
      order by d.day
    )
    from (
      select gs::date as day
      from generate_series((select from_date from params), (select to_date from params), interval '1 day') gs
    ) days
    left join daily d on d.day = days.day
  ), '[]'::jsonb),
  'selectedAgent', (
    select case
      when (select agent_mode from params) = 'AGENT' and t.id is not null
        then jsonb_build_object(
          'id', t.id,
          'name', t.employee_name,
          'tag', t.base_tag
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All ABC Agents',
        'tag', null
      )
    end
    from params p
    left join lateral (
      select t.id, t.employee_name, t.base_tag
      from active_targets t
      limit 1
    ) t on true
  )
)
from params p;
$$;
