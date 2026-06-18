create or replace function public.get_ops_team_report(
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
employee_targets as (
  select
    eu.id,
    eu.employee_name
  from public.employee_users eu
  where eu.is_active = true
    and nullif(trim(coalesce(eu.employee_name, '')), '') is not null
),
active_targets as (
  select et.*
  from employee_targets et
  cross join params p
  where p.agent_mode = 'ALL'
     or (p.agent_mode = 'AGENT' and et.id = p.agent_user_id)
),
base_orders as (
  select
    mo.order_id_clean,
    mo.order_id as shopify_order_id,
    mo.punched_by_name,
    mo.punched_at,
    mo.quick_dispatch_by_name,
    mo.quick_dispatch_at,
    mo.pickup_date,
    case
      when mo.pickup_date ~ '^\d{2}-\d{2}-\d{4}$'
      then to_date(mo.pickup_date, 'DD-MM-YYYY')
    end as pickup_dt
  from public.master_orders mo
  cross join params p
  where mo.punched_at is not null
    and (mo.punched_at at time zone 'Asia/Kolkata')::date between p.from_date and p.to_date
    and not (
      mo.cancelled_at is not null
      and nullif(trim(coalesce(mo.cancelled_at::text, '')), '') is not null
      and upper(trim(coalesce(mo.shopify_status, ''))) = 'UNFULFILLED'
    )
    and (
      p.agent_mode = 'ALL'
      or (
        p.agent_mode = 'UNASSIGNED'
        and nullif(trim(coalesce(mo.punched_by_name, '')), '') is null
      )
      or (
        p.agent_mode = 'AGENT'
        and exists (
          select 1
          from active_targets t
          where upper(trim(coalesce(mo.punched_by_name, ''))) = upper(trim(t.employee_name))
        )
      )
    )
),
calc as (
  select
    bo.order_id_clean,
    bo.shopify_order_id,
    bo.punched_by_name,
    (bo.punched_at at time zone 'Asia/Kolkata')::date as punched_date,
    extract(isodow from (bo.punched_at at time zone 'Asia/Kolkata'))::int as punched_isodow,
    extract(epoch from (bo.quick_dispatch_at - bo.punched_at)) / 86400 as quick_dispatch_days,
    (bo.pickup_dt - (bo.punched_at at time zone 'Asia/Kolkata')::date) as pickup_date_gap_days
  from base_orders bo
),
summary as (
  select
    count(*)::int as punched_orders,
    count(*) filter (where quick_dispatch_days is not null)::int as quick_dispatched_orders,
    count(*) filter (
      where punched_isodow <> 7
        and pickup_date_gap_days is not null
        and pickup_date_gap_days <= 1
    )::int as orders_picked_up,
    round(
      count(*) filter (
        where punched_isodow <> 7
          and pickup_date_gap_days is not null
          and pickup_date_gap_days <= 1
      )::numeric * 100 / nullif(count(*) filter (where punched_isodow <> 7), 0),
      2
    ) as pickup_24h_rate
  from calc
),
daily as (
  select
    c.punched_date as day,
    count(*)::int as punched_orders,
    count(*) filter (where c.quick_dispatch_days is not null)::int as quick_dispatched_orders,
    count(*) filter (
      where c.punched_isodow <> 7
        and c.pickup_date_gap_days is not null
        and c.pickup_date_gap_days <= 1
    )::int as orders_picked_up,
    round(
      count(*) filter (
        where c.punched_isodow <> 7
          and c.pickup_date_gap_days is not null
          and c.pickup_date_gap_days <= 1
      )::numeric * 100 / nullif(count(*) filter (where c.punched_isodow <> 7), 0),
      2
    ) as pickup_24h_rate
  from calc c
  group by c.punched_date
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'punchedOrders', coalesce((select punched_orders from summary), 0),
    'quickDispatchedOrders', coalesce((select quick_dispatched_orders from summary), 0),
    'ordersPickedUp', coalesce((select orders_picked_up from summary), 0),
    'pickup24hRate', coalesce((select pickup_24h_rate from summary), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'punchedOrders', coalesce(d.punched_orders, 0),
        'quickDispatchedOrders', coalesce(d.quick_dispatched_orders, 0),
        'ordersPickedUp', coalesce(d.orders_picked_up, 0),
        'pickup24hRate', coalesce(d.pickup_24h_rate, 0)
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
          'tag', null
        )
      when (select agent_mode from params) = 'UNASSIGNED'
        then jsonb_build_object(
          'id', null,
          'name', 'Unassigned',
          'tag', null
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All OPS Agents',
        'tag', null
      )
    end
    from params p
    left join lateral (
      select t.id, t.employee_name
      from active_targets t
      limit 1
    ) t on true
  )
)
from params p;
$$;
