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
    eu.abc_report_tags
  from public.employee_users eu
  where eu.is_active = true
    and coalesce(cardinality(eu.abc_report_tags), 0) > 0
),
active_targets as (
  select et.*
  from employee_tags et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
base_orders as (
  select f.*
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist between p.from_date and p.to_date
    and coalesce(cardinality(f.abc_agent_user_ids), 0) > 0
    and (
      p.agent_mode = 'ALL'
      or (p.agent_mode = 'AGENT' and p.agent_user_id is not null and f.abc_agent_user_ids @> array[p.agent_user_id]::uuid[])
    )
),
summary as (
  select
    count(*) filter (where payment_group = 'COD')::int as cod_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)::numeric(12,2) as cod_total_value,
    count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')::int as cod_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)::numeric(12,2) as cod_cancelled_value,
    count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')::int as cod_rto,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)::numeric(12,2) as cod_rto_value,
    (
      count(*) filter (where payment_group = 'COD')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
    )::int as cod_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as cod_net_value,
    count(*) filter (where payment_group = 'PREPAID')::int as prepaid_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)::numeric(12,2) as prepaid_total_value,
    count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')::int as prepaid_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)::numeric(12,2) as prepaid_cancelled_value,
    count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')::int as prepaid_rto,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)::numeric(12,2) as prepaid_rto_value,
    (
      count(*) filter (where payment_group = 'PREPAID')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as prepaid_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as prepaid_net_value,
    (count(*) filter (where payment_group = 'COD') + count(*) filter (where payment_group = 'PREPAID'))::int as total_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
    )::numeric(12,2) as total_value,
    (
      count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
    )::int as total_cancelled,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
    )::numeric(12,2) as total_cancelled_value,
    (
      count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
      + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as total_rto,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as total_rto_value,
    (
      count(*) filter (where payment_group = 'COD')
      + count(*) filter (where payment_group = 'PREPAID')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as total_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as total_net_value,
    round(
      (
        count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
        + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
      )::numeric * 100
      / nullif(
        (
          count(*) filter (where payment_group = 'COD')
          + count(*) filter (where payment_group = 'PREPAID')
        )::numeric,
        0
      ),
      2
    ) as total_rto_pct,
    round(
      count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'COD')::numeric, 0),
      2
    ) as cod_rto_pct,
    round(
      count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'PREPAID')::numeric, 0),
      2
    ) as prepaid_rto_pct
  from base_orders
),
daily as (
  select
    bo.order_date_ist as day,
    count(*) filter (where payment_group = 'COD')::int as cod_orders,
    coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)::numeric(12,2) as cod_total_value,
    count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')::int as cod_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)::numeric(12,2) as cod_cancelled_value,
    count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')::int as cod_rto,
    coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)::numeric(12,2) as cod_rto_value,
    (
      count(*) filter (where payment_group = 'COD')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
    )::int as cod_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as cod_net_value,
    count(*) filter (where payment_group = 'PREPAID')::int as prepaid_orders,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)::numeric(12,2) as prepaid_total_value,
    count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')::int as prepaid_cancelled,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)::numeric(12,2) as prepaid_cancelled_value,
    count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')::int as prepaid_rto,
    coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)::numeric(12,2) as prepaid_rto_value,
    (
      count(*) filter (where payment_group = 'PREPAID')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as prepaid_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as prepaid_net_value,
    (count(*) filter (where payment_group = 'COD') + count(*) filter (where payment_group = 'PREPAID'))::int as total_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
    )::numeric(12,2) as total_value,
    (
      count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
    )::int as total_cancelled,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
    )::numeric(12,2) as total_cancelled_value,
    (
      count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
      + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as total_rto,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as total_rto_value,
    (
      count(*) filter (where payment_group = 'COD')
      + count(*) filter (where payment_group = 'PREPAID')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled')
      - count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
      - count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
    )::int as total_net_orders,
    (
      coalesce(sum(order_total) filter (where payment_group = 'COD'), 0)
      + coalesce(sum(order_total) filter (where payment_group = 'PREPAID'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'Cancelled'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'COD' and current_final_status = 'RTO'), 0)
      - coalesce(sum(order_total) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO'), 0)
    )::numeric(12,2) as total_net_value,
    round(
      (
        count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')
        + count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')
      )::numeric * 100
      / nullif(
        (
          count(*) filter (where payment_group = 'COD')
          + count(*) filter (where payment_group = 'PREPAID')
        )::numeric,
        0
      ),
      2
    ) as total_rto_pct,
    round(
      count(*) filter (where payment_group = 'COD' and current_final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'COD')::numeric, 0),
      2
    ) as cod_rto_pct,
    round(
      count(*) filter (where payment_group = 'PREPAID' and current_final_status = 'RTO')::numeric * 100
      / nullif(count(*) filter (where payment_group = 'PREPAID')::numeric, 0),
      2
    ) as prepaid_rto_pct
  from base_orders bo
  group by bo.order_date_ist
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
          'tag', array_to_string(t.abc_report_tags, ', '),
          'tags', t.abc_report_tags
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
      select t.id, t.employee_name, t.abc_report_tags
      from active_targets t
      limit 1
    ) t on true
  )
)
from params p;
$$;
