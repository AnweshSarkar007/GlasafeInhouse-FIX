create or replace function public.get_ofd_ndr_rto_report(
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
    rv.*
  from public.order_journey_rollup_view rv
  cross join params p
  where (rv.order_date::timestamptz::date between p.from_date and p.to_date)
    and (
      p.agent_mode = 'ALL'
      or (
        p.agent_mode = 'UNASSIGNED'
        and rv.latest_agent_user_id is null
      )
      or (
        p.agent_mode = 'AGENT'
        and rv.latest_agent_user_id = p.agent_user_id
      )
    )
),
summary as (
  select
    count(*)::int as total_journey_orders,
    count(*) filter (where delivered)::int as delivered_orders,
    count(*) filter (where ofd)::int as ofd_orders,
    count(*) filter (where ndr1 or ndr2 or ndr3 or ndr4)::int as ndr_orders,
    count(*) filter (where rto)::int as rto_orders,
    count(*) filter (where rto_recovery)::int as rto_recovery_orders,
    count(*) filter (where resolved)::int as resolved_orders,
    count(*) filter (where (ndr1 or ndr2 or ndr3 or ndr4) and delivered)::int as ndr_delivered_orders,
    count(*) filter (where (ndr1 or ndr2 or ndr3 or ndr4) and rto)::int as ndr_rto_orders,
    count(*) filter (where ofd and delivered)::int as ofd_delivered_orders
  from base_orders
),
daily as (
  select
    bo.order_date::timestamptz::date as day,
    count(*)::int as total_journey_orders,
    count(*) filter (where bo.delivered)::int as delivered_orders,
    count(*) filter (where bo.ofd)::int as ofd_orders,
    count(*) filter (where bo.ndr1 or bo.ndr2 or bo.ndr3 or bo.ndr4)::int as ndr_orders,
    count(*) filter (where bo.rto)::int as rto_orders,
    count(*) filter (where bo.rto_recovery)::int as rto_recovery_orders,
    count(*) filter (where bo.resolved)::int as resolved_orders,
    count(*) filter (where (bo.ndr1 or bo.ndr2 or bo.ndr3 or bo.ndr4) and bo.delivered)::int as ndr_delivered_orders,
    count(*) filter (where (bo.ndr1 or bo.ndr2 or bo.ndr3 or bo.ndr4) and bo.rto)::int as ndr_rto_orders,
    count(*) filter (where bo.ofd and bo.delivered)::int as ofd_delivered_orders
  from base_orders bo
  group by bo.order_date::timestamptz::date
),
rows as (
  select
    bo.order_id_clean,
    bo.order_id,
    bo.order_date,
    bo.customer_name,
    bo.phone,
    bo.payment_method,
    bo.order_total,
    bo.courier_service,
    bo.awb,
    bo.current_status,
    bo.shopify_status,
    bo.cancelled_at,
    bo.ofd,
    bo.ndr1,
    bo.ndr2,
    bo.ndr3,
    bo.ndr4,
    bo.rto,
    bo.delivered,
    bo.rto_manual_dispatch,
    bo.rto_new_order_created,
    bo.rto_recovery,
    bo.resolved,
    bo.latest_event_type,
    bo.latest_event_status,
    bo.latest_agent_name
  from base_orders bo
  order by bo.order_date desc, bo.order_id_clean asc
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'totalJourneyOrders', coalesce((select total_journey_orders from summary), 0),
    'deliveredOrders', coalesce((select delivered_orders from summary), 0),
    'ofdOrders', coalesce((select ofd_orders from summary), 0),
    'ndrOrders', coalesce((select ndr_orders from summary), 0),
    'rtoOrders', coalesce((select rto_orders from summary), 0),
    'rtoRecoveryOrders', coalesce((select rto_recovery_orders from summary), 0),
    'resolvedOrders', coalesce((select resolved_orders from summary), 0),
    'ndrDeliveredOrders', coalesce((select ndr_delivered_orders from summary), 0),
    'ndrRtoOrders', coalesce((select ndr_rto_orders from summary), 0),
    'ofdDeliveredOrders', coalesce((select ofd_delivered_orders from summary), 0),
    'deliveredPct',
      coalesce(round(
        coalesce((select delivered_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select total_journey_orders from summary), 0), 0),
        2
      ), 0),
    'ndrToDeliveredPct',
      coalesce(round(
        coalesce((select ndr_delivered_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ndr_orders from summary), 0), 0),
        2
      ), 0),
    'ndrToRtoPct',
      coalesce(round(
        coalesce((select ndr_rto_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ndr_orders from summary), 0), 0),
        2
      ), 0),
    'ofdToDeliveredPct',
      coalesce(round(
        coalesce((select ofd_delivered_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'rtoRecoveryPct',
      coalesce(round(
        coalesce((select rto_recovery_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select rto_orders from summary), 0), 0),
        2
      ), 0),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(d.day, 'YYYY-MM-DD'),
        'totalJourneyOrders', coalesce(d.total_journey_orders, 0),
        'deliveredOrders', coalesce(d.delivered_orders, 0),
        'ofdOrders', coalesce(d.ofd_orders, 0),
        'ndrOrders', coalesce(d.ndr_orders, 0),
        'rtoOrders', coalesce(d.rto_orders, 0),
        'rtoRecoveryOrders', coalesce(d.rto_recovery_orders, 0),
        'resolvedOrders', coalesce(d.resolved_orders, 0),
        'ndrDeliveredOrders', coalesce(d.ndr_delivered_orders, 0),
        'ndrRtoOrders', coalesce(d.ndr_rto_orders, 0),
        'ofdDeliveredOrders', coalesce(d.ofd_delivered_orders, 0),
        'deliveredPct',
          coalesce(round(
            coalesce(d.delivered_orders, 0)::numeric * 100
            / nullif(coalesce(d.total_journey_orders, 0), 0),
            2
          ), 0),
        'ndrToDeliveredPct',
          coalesce(round(
            coalesce(d.ndr_delivered_orders, 0)::numeric * 100
            / nullif(coalesce(d.ndr_orders, 0), 0),
            2
          ), 0),
        'ndrToRtoPct',
          coalesce(round(
            coalesce(d.ndr_rto_orders, 0)::numeric * 100
            / nullif(coalesce(d.ndr_orders, 0), 0),
            2
          ), 0),
        'ofdToDeliveredPct',
          coalesce(round(
            coalesce(d.ofd_delivered_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'rtoRecoveryPct',
          coalesce(round(
            coalesce(d.rto_recovery_orders, 0)::numeric * 100
            / nullif(coalesce(d.rto_orders, 0), 0),
            2
          ), 0)
      )
      order by d.day
    )
    from (
      select gs::date as day
      from generate_series((select from_date from params), (select to_date from params), interval '1 day') gs
    ) days
    left join daily d on d.day = days.day
  ), '[]'::jsonb),
  'rows', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'orderIdClean', r.order_id_clean,
        'orderId', r.order_id,
        'orderDate', to_char(r.order_date::timestamptz::date, 'YYYY-MM-DD'),
        'customerName', r.customer_name,
        'phone', r.phone,
        'paymentMethod', r.payment_method,
        'orderValue', r.order_total,
        'courierService', r.courier_service,
        'awb', r.awb,
        'currentStatus', r.current_status,
        'shopifyStatus', r.shopify_status,
        'ofd', r.ofd,
        'ndr1', r.ndr1,
        'ndr2', r.ndr2,
        'ndr3', r.ndr3,
        'ndr4', r.ndr4,
        'rto', r.rto,
        'delivered', r.delivered,
        'rtoManualDispatch', r.rto_manual_dispatch,
        'rtoNewOrderCreated', r.rto_new_order_created,
        'rtoRecovery', r.rto_recovery,
        'resolved', r.resolved,
        'latestEventType', r.latest_event_type,
        'latestEventStatus', r.latest_event_status,
        'agentName', r.latest_agent_name
      )
      order by r.order_date desc, r.order_id_clean asc
    )
    from rows r
  ), '[]'::jsonb),
  'selectedAgent', (
    select case
      when (select agent_mode from params) = 'AGENT' and t.id is not null
        then jsonb_build_object(
          'id', t.id,
          'name', t.employee_name,
          'tag', t.employee_name
        )
      when (select agent_mode from params) = 'UNASSIGNED'
        then jsonb_build_object(
          'id', null,
          'name', 'Unassigned',
          'tag', 'Unassigned'
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All Journey Orders',
        'tag', 'All Journey Orders'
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
