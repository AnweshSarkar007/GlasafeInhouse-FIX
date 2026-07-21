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
    f.order_id_clean,
    f.order_id,
    f.order_date_ist,
    f.current_is_cancelled,
    f.punched_at,
    f.punched_by_name,
    f.punched_date,
    f.punched_isodow,
    f.quick_dispatch_days,
    f.pickup_date_gap_days,
    f.punched_by_user_id
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist between p.from_date and p.to_date
    and (
      p.agent_mode = 'ALL'
      or (
        p.agent_mode = 'UNASSIGNED'
        and f.punched_by_user_id is null
        and nullif(trim(coalesce(f.punched_by_name, '')), '') is null
      )
      or (
        p.agent_mode = 'AGENT'
        and (
          f.punched_by_user_id = p.agent_user_id
          or exists (
            select 1
            from active_targets t
            where upper(trim(coalesce(f.punched_by_name, ''))) = upper(trim(t.employee_name))
          )
        )
      )
    )
),
calc as (
  select
    bo.order_id_clean,
    bo.order_id,
    bo.order_date_ist,
    bo.current_is_cancelled,
    bo.punched_at,
    bo.punched_by_name,
    bo.punched_date,
    bo.punched_isodow,
    bo.quick_dispatch_days,
    bo.pickup_date_gap_days
  from base_orders bo
),
summary as (
  select
    count(*)::int as orders,
    count(*) filter (where current_is_cancelled)::int as cancelled_orders,
    count(*) filter (where not current_is_cancelled)::int as net_orders,
    count(*) filter (
      where not current_is_cancelled
        and punched_at is not null
    )::int as punched_orders,
    count(*) filter (where not current_is_cancelled and quick_dispatch_days is not null)::int as quick_dispatched_orders,
    count(*) filter (
      where not current_is_cancelled
        and punched_at is not null
        and pickup_date_gap_days is not null
        and pickup_date_gap_days <= 1
    )::int as orders_picked_up,
    count(*) filter (
      where not current_is_cancelled
        and punched_at is not null
        and pickup_date_gap_days is not null
        and pickup_date_gap_days <= 2
    )::int as orders_picked_up_48h,
    round(
      count(*) filter (
        where not current_is_cancelled
          and punched_at is not null
          and punched_isodow <> 7
          and pickup_date_gap_days is not null
          and pickup_date_gap_days <= 1
      )::numeric * 100 / nullif(count(*) filter (where not current_is_cancelled and punched_at is not null and punched_isodow <> 7), 0),
      2
    ) as pickup_24h_rate,
    round(
      count(*) filter (
        where not current_is_cancelled
          and punched_at is not null
          and punched_isodow <> 7
          and pickup_date_gap_days is not null
          and pickup_date_gap_days <= 2
      )::numeric * 100 / nullif(count(*) filter (where not current_is_cancelled and punched_at is not null and punched_isodow <> 7), 0),
      2
    ) as pickup_48h_rate
  from calc
),
daily as (
  select
    c.order_date_ist as day,
    count(*)::int as orders,
    count(*) filter (where c.current_is_cancelled)::int as cancelled_orders,
    count(*) filter (where not c.current_is_cancelled)::int as net_orders,
    count(*) filter (where not c.current_is_cancelled and c.punched_at is not null)::int as punched_orders,
    count(*) filter (where not c.current_is_cancelled and c.quick_dispatch_days is not null)::int as quick_dispatched_orders,
    count(*) filter (
      where not c.current_is_cancelled
        and c.punched_at is not null
        and c.pickup_date_gap_days is not null
        and c.pickup_date_gap_days <= 1
    )::int as orders_picked_up,
    count(*) filter (
      where not c.current_is_cancelled
        and c.punched_at is not null
        and c.pickup_date_gap_days is not null
        and c.pickup_date_gap_days <= 2
    )::int as orders_picked_up_48h,
    round(
      count(*) filter (
        where not c.current_is_cancelled
          and c.punched_at is not null
          and c.punched_isodow <> 7
          and c.pickup_date_gap_days is not null
          and c.pickup_date_gap_days <= 1
      )::numeric * 100 / nullif(count(*) filter (where not c.current_is_cancelled and c.punched_at is not null and c.punched_isodow <> 7), 0),
      2
    ) as pickup_24h_rate,
    round(
      count(*) filter (
        where not c.current_is_cancelled
          and c.punched_at is not null
          and c.punched_isodow <> 7
          and c.pickup_date_gap_days is not null
          and c.pickup_date_gap_days <= 2
      )::numeric * 100 / nullif(count(*) filter (where not c.current_is_cancelled and c.punched_at is not null and c.punched_isodow <> 7), 0),
      2
    ) as pickup_48h_rate
  from calc c
  group by c.order_date_ist
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'orders', coalesce((select orders from summary), 0),
    'cancelledOrders', coalesce((select cancelled_orders from summary), 0),
    'netOrders', coalesce((select net_orders from summary), 0),
    'punchedOrders', coalesce((select punched_orders from summary), 0),
    'quickDispatchedOrders', coalesce((select quick_dispatched_orders from summary), 0),
    'ordersPickedUp', coalesce((select orders_picked_up from summary), 0),
    'ordersPickedUp48h', coalesce((select orders_picked_up_48h from summary), 0),
    'pickup24hRate', coalesce((select pickup_24h_rate from summary), 0),
    'pickup48hRate', coalesce((select pickup_48h_rate from summary), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'orders', coalesce(d.orders, 0),
        'cancelledOrders', coalesce(d.cancelled_orders, 0),
        'netOrders', coalesce(d.net_orders, 0),
        'punchedOrders', coalesce(d.punched_orders, 0),
        'quickDispatchedOrders', coalesce(d.quick_dispatched_orders, 0),
        'ordersPickedUp', coalesce(d.orders_picked_up, 0),
        'ordersPickedUp48h', coalesce(d.orders_picked_up_48h, 0),
        'pickup24hRate', coalesce(d.pickup_24h_rate, 0)
        ,
        'pickup48hRate', coalesce(d.pickup_48h_rate, 0)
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
