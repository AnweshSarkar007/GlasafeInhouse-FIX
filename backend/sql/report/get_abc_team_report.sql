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
ist_bounds as (
  select
    (p.from_date::timestamp at time zone 'Asia/Kolkata') as ts_start,
    ((p.to_date + 1)::timestamp at time zone 'Asia/Kolkata') as ts_end_exclusive
  from params p
),
employee_targets as (
  select
    eu.id,
    eu.employee_name,
    eu.abc_report_tags as report_tags
  from public.employee_users eu
  where eu.is_active = true
    and coalesce(cardinality(eu.abc_report_tags), 0) > 0
),
active_targets as (
  select et.*
  from employee_targets et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
shopify_agg as (
  select
    replace(name, '#', '') as order_id_clean,
    max(tags) as tags,
    max(payment_method) as payment_method
  from public.shopify
  group by replace(name, '#', '')
),
base_orders as (
  select
    mo.order_id as order_id,
    mo.order_date as created_at,
    mo.customer_name as customer_name,
    mo.phone as phone_number,
    mo.order_total::numeric(12,2) as total,
    mo.cancelled_at as cancelled_at,
    mo.order_id_clean,
    mo.current_status,
    mo.shopify_status,
    s.tags,
    s.payment_method
  from public.master_orders mo
  left join shopify_agg s
    on s.order_id_clean = mo.order_id_clean
  cross join ist_bounds b
  where mo.order_date >= b.ts_start
    and mo.order_date < b.ts_end_exclusive
    and exists (
      select 1
      from active_targets at
      cross join lateral unnest(at.report_tags) as rt(tag)
      where coalesce(s.tags, '') ilike '%' || rt.tag || '%'
    )
),
marked_orders as (
  select
    bo.*,
    case
      when bo.cancelled_at is not null
        and trim(bo.cancelled_at::text) <> ''
        and upper(trim(coalesce(bo.shopify_status, ''))) = 'UNFULFILLED'
      then 'Cancelled'
      when upper(trim(coalesce(bo.current_status, ''))) in (
        'RTO',
        'RTO IN TRANSIT',
        'REACHED BACK AT_SELLER_CITY',
        'REACHED BACK AT SELLER CITY',
        'DESTROYED'
      )
      then 'RTO'
      else 'Delivered'
    end as order_status
  from base_orders bo
),
summary as (
  select
    count(*)::int as total_orders,
    coalesce(sum(total), 0)::numeric(12,2) as total_value,
    sum(case when order_status = 'Delivered' then 1 else 0 end)::int as total_final_orders,
    coalesce(sum(case when order_status = 'Delivered' then total else 0 end), 0)::numeric(12,2) as total_final_value,
    sum(case when order_status = 'RTO' then 1 else 0 end)::int as total_rto,
    coalesce(sum(case when order_status = 'RTO' then total else 0 end), 0)::numeric(12,2) as total_rto_value,
    sum(case when order_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    coalesce(sum(case when order_status = 'Cancelled' then total else 0 end), 0)::numeric(12,2) as total_cancelled_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' then 1 else 0 end)::int as cod_orders,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' then total else 0 end), 0)::numeric(12,2) as cod_total_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'Delivered' then 1 else 0 end)::int as cod_final_orders,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'Delivered' then total else 0 end), 0)::numeric(12,2) as cod_final_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'RTO' then 1 else 0 end)::int as cod_rto,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'RTO' then total else 0 end), 0)::numeric(12,2) as cod_rto_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'Cancelled' then 1 else 0 end)::int as cod_cancelled,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) = 'COD' and order_status = 'Cancelled' then total else 0 end), 0)::numeric(12,2) as cod_cancelled_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' then 1 else 0 end)::int as prepaid_orders,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' then total else 0 end), 0)::numeric(12,2) as prepaid_total_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'Delivered' then 1 else 0 end)::int as prepaid_final_orders,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'Delivered' then total else 0 end), 0)::numeric(12,2) as prepaid_final_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'RTO' then 1 else 0 end)::int as prepaid_rto,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'RTO' then total else 0 end), 0)::numeric(12,2) as prepaid_rto_value,
    sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'Cancelled' then 1 else 0 end)::int as prepaid_cancelled,
    coalesce(sum(case when upper(trim(coalesce(payment_method, ''))) <> 'COD' and order_status = 'Cancelled' then total else 0 end), 0)::numeric(12,2) as prepaid_cancelled_value
  from marked_orders
),
daily as (
  select
    (mo.created_at at time zone 'Asia/Kolkata')::date as day,
    count(*)::int as total_orders,
    coalesce(sum(mo.total), 0)::numeric(12,2) as total_value,
    sum(case when mo.order_status = 'Delivered' then 1 else 0 end)::int as total_final_orders,
    coalesce(sum(case when mo.order_status = 'Delivered' then mo.total else 0 end), 0)::numeric(12,2) as total_final_value,
    sum(case when mo.order_status = 'RTO' then 1 else 0 end)::int as total_rto,
    coalesce(sum(case when mo.order_status = 'RTO' then mo.total else 0 end), 0)::numeric(12,2) as total_rto_value,
    sum(case when mo.order_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    coalesce(sum(case when mo.order_status = 'Cancelled' then mo.total else 0 end), 0)::numeric(12,2) as total_cancelled_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' then 1 else 0 end)::int as cod_orders,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' then mo.total else 0 end), 0)::numeric(12,2) as cod_total_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'Delivered' then 1 else 0 end)::int as cod_final_orders,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'Delivered' then mo.total else 0 end), 0)::numeric(12,2) as cod_final_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'RTO' then 1 else 0 end)::int as cod_rto,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'RTO' then mo.total else 0 end), 0)::numeric(12,2) as cod_rto_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'Cancelled' then 1 else 0 end)::int as cod_cancelled,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.order_status = 'Cancelled' then mo.total else 0 end), 0)::numeric(12,2) as cod_cancelled_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' then 1 else 0 end)::int as prepaid_orders,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' then mo.total else 0 end), 0)::numeric(12,2) as prepaid_total_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'Delivered' then 1 else 0 end)::int as prepaid_final_orders,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'Delivered' then mo.total else 0 end), 0)::numeric(12,2) as prepaid_final_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'RTO' then 1 else 0 end)::int as prepaid_rto,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'RTO' then mo.total else 0 end), 0)::numeric(12,2) as prepaid_rto_value,
    sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'Cancelled' then 1 else 0 end)::int as prepaid_cancelled,
    coalesce(sum(case when upper(trim(coalesce(mo.payment_method, ''))) <> 'COD' and mo.order_status = 'Cancelled' then mo.total else 0 end), 0)::numeric(12,2) as prepaid_cancelled_value
  from marked_orders mo
  group by (mo.created_at at time zone 'Asia/Kolkata')::date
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
    'codNetOrders', coalesce((select cod_final_orders from summary), 0),
    'codNetValue', coalesce((select cod_final_value from summary), 0),
    'prepaidOrders', coalesce((select prepaid_orders from summary), 0),
    'prepaidTotalValue', coalesce((select prepaid_total_value from summary), 0),
    'prepaidCancelled', coalesce((select prepaid_cancelled from summary), 0),
    'prepaidCancelledValue', coalesce((select prepaid_cancelled_value from summary), 0),
    'prepaidRto', coalesce((select prepaid_rto from summary), 0),
    'prepaidRtoValue', coalesce((select prepaid_rto_value from summary), 0),
    'prepaidNetOrders', coalesce((select prepaid_final_orders from summary), 0),
    'prepaidNetValue', coalesce((select prepaid_final_value from summary), 0),
    'totalCancelled', coalesce((select total_cancelled from summary), 0),
    'totalCancelledValue', coalesce((select total_cancelled_value from summary), 0),
    'totalRto', coalesce((select total_rto from summary), 0),
    'totalRtoValue', coalesce((select total_rto_value from summary), 0),
    'totalRtoPct', round(
      coalesce((select total_rto from summary), 0)::numeric * 100
      / nullif(coalesce((select total_orders from summary), 0)::numeric, 0),
      2
    ),
    'totalNetOrders', coalesce((select total_final_orders from summary), 0),
    'totalNetValue', coalesce((select total_final_value from summary), 0),
    'codRtoPct', round(
      coalesce((select cod_rto from summary), 0)::numeric * 100
      / nullif(coalesce((select cod_orders from summary), 0)::numeric, 0),
      2
    ),
    'prepaidRtoPct', round(
      coalesce((select prepaid_rto from summary), 0)::numeric * 100
      / nullif(coalesce((select prepaid_orders from summary), 0)::numeric, 0),
      2
    ),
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
        'codNetOrders', coalesce(d.cod_final_orders, 0),
        'codNetValue', coalesce(d.cod_final_value, 0),
        'prepaidOrders', coalesce(d.prepaid_orders, 0),
        'prepaidTotalValue', coalesce(d.prepaid_total_value, 0),
        'prepaidCancelled', coalesce(d.prepaid_cancelled, 0),
        'prepaidCancelledValue', coalesce(d.prepaid_cancelled_value, 0),
        'prepaidRto', coalesce(d.prepaid_rto, 0),
        'prepaidRtoValue', coalesce(d.prepaid_rto_value, 0),
        'prepaidNetOrders', coalesce(d.prepaid_final_orders, 0),
        'prepaidNetValue', coalesce(d.prepaid_final_value, 0),
        'totalCancelled', coalesce(d.total_cancelled, 0),
        'totalCancelledValue', coalesce(d.total_cancelled_value, 0),
        'totalRto', coalesce(d.total_rto, 0),
        'totalRtoValue', coalesce(d.total_rto_value, 0),
        'totalRtoPct', round(
          coalesce(d.total_rto, 0)::numeric * 100
          / nullif(coalesce(d.total_orders, 0)::numeric, 0),
          2
        ),
        'totalNetOrders', coalesce(d.total_final_orders, 0),
        'totalNetValue', coalesce(d.total_final_value, 0),
        'codRtoPct', round(
          coalesce(d.cod_rto, 0)::numeric * 100
          / nullif(coalesce(d.cod_orders, 0)::numeric, 0),
          2
        ),
        'prepaidRtoPct', round(
          coalesce(d.prepaid_rto, 0)::numeric * 100
          / nullif(coalesce(d.prepaid_orders, 0)::numeric, 0),
          2
        )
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
          'tag', array_to_string(t.report_tags, ', '),
          'tags', t.report_tags
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All ABC Agents',
        'tag', null,
        'tags', null
      )
    end
    from params p
    left join lateral (
      select t.id, t.employee_name, t.report_tags
      from active_targets t
      order by t.employee_name
      limit 1
    ) t on true
  )
)
from params p;
$$;
