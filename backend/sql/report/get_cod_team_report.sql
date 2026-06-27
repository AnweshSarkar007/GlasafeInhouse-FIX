create or replace function public.get_cod_team_report(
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
    eu.cod_report_tags as report_tags
  from public.employee_users eu
  where eu.is_active = true
    and coalesce(cardinality(eu.cod_report_tags), 0) > 0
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
    mo.order_id_clean,
    mo.order_id as shopify_order_id,
    mo.order_date as shopify_order_date,
    mo.payment_method,
    mo.shopify_status,
    mo.cancelled_at,
    mo.current_status,
    s.tags
  from public.master_orders mo
  left join shopify_agg s
    on s.order_id_clean = mo.order_id_clean
  cross join ist_bounds b
  where mo.order_date >= b.ts_start
    and mo.order_date < b.ts_end_exclusive
    and upper(trim(coalesce(mo.payment_method, ''))) = 'COD'
    and exists (
      select 1
      from active_targets at
      cross join lateral unnest(at.report_tags) as rt(tag)
      where coalesce(s.tags, '') ilike '%' || rt.tag || '%'
    )
),
c2p_orders as (
  select
    mo.order_id_clean,
    mo.order_date as shopify_order_date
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
      where coalesce(s.tags, '') ilike '%' || rt.tag || '_C2P%'
    )
),
final_data as (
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
      when upper(trim(coalesce(bo.current_status, ''))) = 'DELIVERED'
      then 'Delivered'
      else 'Not RTO'
    end as final_status
  from base_orders bo
),
summary as (
  select
    count(*)::int as total_cod_confirmed,
    sum(case when final_status = 'RTO' then 1 else 0 end)::int as total_rto,
    sum(case when final_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    (count(*) - sum(case when final_status = 'Cancelled' then 1 else 0 end))::int as net_orders,
    round(
      sum(case when final_status = 'RTO' then 1 else 0 end)::numeric * 100
      / nullif(
        count(*) - sum(case when final_status = 'Cancelled' then 1 else 0 end),
        0
      ),
      2
    ) as rto_pct
  from final_data
),
daily as (
  select
    (fd.shopify_order_date at time zone 'Asia/Kolkata')::date as day,
    count(*)::int as total_cod_confirmed,
    sum(case when fd.final_status = 'RTO' then 1 else 0 end)::int as total_rto,
    sum(case when fd.final_status = 'Cancelled' then 1 else 0 end)::int as total_cancelled,
    (count(*) - sum(case when fd.final_status = 'Cancelled' then 1 else 0 end))::int as net_orders,
    round(
      sum(case when fd.final_status = 'RTO' then 1 else 0 end)::numeric * 100
      / nullif(
        count(*) - sum(case when fd.final_status = 'Cancelled' then 1 else 0 end),
        0
      ),
      2
    ) as rto_pct
  from final_data fd
  group by (fd.shopify_order_date at time zone 'Asia/Kolkata')::date
),
c2p_summary as (
  select
    count(*)::int as total_c2p
  from c2p_orders
),
c2p_daily as (
  select
    (co.shopify_order_date at time zone 'Asia/Kolkata')::date as day,
    count(*)::int as total_c2p
  from c2p_orders co
  group by (co.shopify_order_date at time zone 'Asia/Kolkata')::date
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalCodConfirmed', coalesce((select total_cod_confirmed from summary), 0),
    'rto', coalesce((select total_rto from summary), 0),
    'cancelled', coalesce((select total_cancelled from summary), 0),
    'netDelivered', coalesce((select net_orders from summary), 0),
    'rtoPct', coalesce((select rto_pct from summary), 0),
    'c2p', coalesce((select total_c2p from c2p_summary), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'totalCodConfirmed', coalesce(d.total_cod_confirmed, 0),
        'rto', coalesce(d.total_rto, 0),
        'cancelled', coalesce(d.total_cancelled, 0),
        'netDelivered', coalesce(d.net_orders, 0),
        'rtoPct', coalesce(d.rto_pct, 0),
        'c2p', coalesce(cd.total_c2p, 0)
      )
      order by d.day
    )
    from (
      select gs::date as day
      from generate_series((select from_date from params), (select to_date from params), interval '1 day') gs
    ) days
    left join daily d on d.day = days.day
    left join c2p_daily cd on cd.day = days.day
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
        'name', 'All COD Agents',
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
