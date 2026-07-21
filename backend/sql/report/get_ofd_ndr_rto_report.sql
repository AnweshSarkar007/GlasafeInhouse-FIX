drop function if exists public.get_ofd_ndr_rto_report(date, date, uuid, text);

create or replace function public.get_ofd_ndr_rto_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL',
  p_row_limit integer default 500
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
    p_agent_user_id as agent_user_id,
    greatest(coalesce(p_row_limit, 500), 0) as row_limit
),
employee_targets as (
  select
    eu.id,
    eu.employee_name,
    eu.user_role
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
     or p.agent_mode = 'UNASSIGNED'
),
base_rows as (
  select
    f.order_id_clean,
    f.order_id,
    f.order_date_ist,
    f.ofd_date,
    f.ofd_ts,
    f.ofd_agent_name,
    f.customer_name,
    f.phone,
    f.payment_method,
    f.order_total,
    f.courier_service,
    f.awb,
    f.current_status,
    f.shopify_status,
    f.cancelled_at,
    f.journey_delivered,
    f.journey_rto,
    f.journey_ndr1,
    f.journey_ndr2,
    f.journey_ndr3,
    f.journey_ndr4,
    f.journey_ofd_to_ndr,
    f.journey_rto_recovery
  from public.report_order_facts f
  cross join params p
  where f.ofd_date between p.from_date and p.to_date
    and (
      p.agent_mode = 'ALL'
      or (p.agent_mode = 'UNASSIGNED' and f.ofd_agent_user_id is null)
      or (p.agent_mode = 'AGENT' and f.ofd_agent_user_id = p.agent_user_id)
    )
),
classified as (
  select
    f.*,
    case
      when f.journey_delivered then 'Delivered'
      when f.journey_rto then 'RTO'
      when f.journey_ndr1
        or f.journey_ndr2
        or f.journey_ndr3
        or f.journey_ndr4
        or f.journey_ofd_to_ndr
      then 'NDR'
      else 'Current OFD'
    end as outcome
  from base_rows f
),
total_rows as (
  select count(*)::int as total_rows
  from classified
),
summary as (
  select
    count(*)::int as ofd_orders,
    count(*) filter (where outcome = 'Delivered')::int as delivered_orders,
    count(*) filter (where outcome = 'NDR')::int as ndr_orders,
    count(*) filter (where outcome = 'RTO')::int as rto_orders,
    count(*) filter (where outcome = 'Current OFD')::int as current_ofd_orders,
    count(*) filter (where outcome = 'NDR')::int as ofd_to_ndr_orders,
    count(*) filter (where journey_rto)::int as ofd_to_rto_orders,
    count(*) filter (
      where journey_ndr1 or journey_ndr2 or journey_ndr3 or journey_ndr4 or journey_ofd_to_ndr
    )::int as ndr_base_orders,
    count(*) filter (
      where (journey_ndr1 or journey_ndr2 or journey_ndr3 or journey_ndr4 or journey_ofd_to_ndr)
        and journey_delivered
    )::int as ndr_to_delivered_orders,
    count(*) filter (
      where (journey_ndr1 or journey_ndr2 or journey_ndr3 or journey_ndr4 or journey_ofd_to_ndr)
        and journey_rto
    )::int as ndr_to_rto_orders,
    count(*) filter (where journey_rto_recovery)::int as rto_recovery_orders
  from classified
),
daily as (
  select
    c.ofd_date as day,
    count(*)::int as ofd_orders,
    count(*) filter (where c.outcome = 'Delivered')::int as delivered_orders,
    count(*) filter (where c.outcome = 'NDR')::int as ndr_orders,
    count(*) filter (where c.outcome = 'RTO')::int as rto_orders,
    count(*) filter (where c.outcome = 'Current OFD')::int as current_ofd_orders,
    count(*) filter (where c.outcome = 'NDR')::int as ofd_to_ndr_orders,
    count(*) filter (where c.journey_rto)::int as ofd_to_rto_orders,
    count(*) filter (
      where c.journey_ndr1 or c.journey_ndr2 or c.journey_ndr3 or c.journey_ndr4 or c.journey_ofd_to_ndr
    )::int as ndr_base_orders,
    count(*) filter (
      where (c.journey_ndr1 or c.journey_ndr2 or c.journey_ndr3 or c.journey_ndr4 or c.journey_ofd_to_ndr)
        and c.journey_delivered
    )::int as ndr_to_delivered_orders,
    count(*) filter (
      where (c.journey_ndr1 or c.journey_ndr2 or c.journey_ndr3 or c.journey_ndr4 or c.journey_ofd_to_ndr)
        and c.journey_rto
    )::int as ndr_to_rto_orders,
    count(*) filter (where c.journey_rto_recovery)::int as rto_recovery_orders
  from classified c
  group by c.ofd_date
),
rows as (
  select
    c.order_id_clean,
    c.order_id,
    to_char(c.order_date_ist, 'YYYY-MM-DD') as order_date,
    to_char(c.ofd_date, 'YYYY-MM-DD') as ofd_date,
    c.ofd_agent_name,
    c.customer_name,
    c.phone,
    c.payment_method,
    c.order_total,
    c.courier_service,
    c.awb,
    c.current_status,
    c.shopify_status,
    c.cancelled_at,
    c.outcome,
    (c.outcome = 'Delivered') as delivered,
    (c.outcome = 'NDR') as ndr,
    (c.outcome = 'RTO') as rto,
    (c.outcome = 'Current OFD') as current_ofd,
    c.journey_rto_recovery as rto_recovery
  from classified c
  order by c.ofd_date desc, c.ofd_ts desc, c.order_id_clean asc
  limit (select row_limit from params)
)
select jsonb_build_object(
  'summary', jsonb_build_object(
    'ofdOrders', coalesce((select ofd_orders from summary), 0),
    'deliveredOrders', coalesce((select delivered_orders from summary), 0),
    'ndrOrders', coalesce((select ndr_orders from summary), 0),
    'rtoOrders', coalesce((select rto_orders from summary), 0),
    'currentOfdOrders', coalesce((select current_ofd_orders from summary), 0),
    'ofdToNdrOrders', coalesce((select ofd_to_ndr_orders from summary), 0),
    'ofdToRtoOrders', coalesce((select ofd_to_rto_orders from summary), 0),
    'ndrBaseOrders', coalesce((select ndr_base_orders from summary), 0),
    'ndrToDeliveredOrders', coalesce((select ndr_to_delivered_orders from summary), 0),
    'ndrToRtoOrders', coalesce((select ndr_to_rto_orders from summary), 0),
    'rtoRecoveryOrders', coalesce((select rto_recovery_orders from summary), 0),
    'ofdDeliveredPct',
      coalesce(round(
        coalesce((select delivered_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'ndrOutcomePct',
      coalesce(round(
        coalesce((select ndr_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'rtoOutcomePct',
      coalesce(round(
        coalesce((select rto_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'ofdToNdrPct',
      coalesce(round(
        coalesce((select ofd_to_ndr_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'ofdToRtoPct',
      coalesce(round(
        coalesce((select ofd_to_rto_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'ndrToDeliveredPct',
      coalesce(round(
        coalesce((select ndr_to_delivered_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ndr_base_orders from summary), 0), 0),
        2
      ), 0),
    'ndrToRtoPct',
      coalesce(round(
        coalesce((select ndr_to_rto_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ndr_base_orders from summary), 0), 0),
        2
      ), 0),
    'currentOfdPct',
      coalesce(round(
        coalesce((select current_ofd_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select ofd_orders from summary), 0), 0),
        2
      ), 0),
    'rtoRecoveryPct',
      coalesce(round(
        coalesce((select rto_recovery_orders from summary), 0)::numeric * 100
        / nullif(coalesce((select rto_orders from summary), 0), 0),
        2
      ), 0),
    'totalRows', coalesce((select total_rows from total_rows), 0),
    'rowLimit', (select row_limit from params),
    'rowsLimited', coalesce((select total_rows from total_rows), 0) > (select row_limit from params),
    'agentMode', (select agent_mode from params),
    'agentUserId', (select agent_user_id from params)
  ),
  'dailyTrend', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'date', to_char(days.day, 'YYYY-MM-DD'),
        'ofdOrders', coalesce(d.ofd_orders, 0),
        'deliveredOrders', coalesce(d.delivered_orders, 0),
        'ndrOrders', coalesce(d.ndr_orders, 0),
        'rtoOrders', coalesce(d.rto_orders, 0),
        'currentOfdOrders', coalesce(d.current_ofd_orders, 0),
        'ofdToNdrOrders', coalesce(d.ofd_to_ndr_orders, 0),
        'ofdToRtoOrders', coalesce(d.ofd_to_rto_orders, 0),
        'ndrBaseOrders', coalesce(d.ndr_base_orders, 0),
        'ndrToDeliveredOrders', coalesce(d.ndr_to_delivered_orders, 0),
        'ndrToRtoOrders', coalesce(d.ndr_to_rto_orders, 0),
        'rtoRecoveryOrders', coalesce(d.rto_recovery_orders, 0),
        'ofdDeliveredPct',
          coalesce(round(
            coalesce(d.delivered_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'ndrOutcomePct',
          coalesce(round(
            coalesce(d.ndr_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'rtoOutcomePct',
          coalesce(round(
            coalesce(d.rto_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'ofdToNdrPct',
          coalesce(round(
            coalesce(d.ofd_to_ndr_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'ofdToRtoPct',
          coalesce(round(
            coalesce(d.ofd_to_rto_orders, 0)::numeric * 100
            / nullif(coalesce(d.ofd_orders, 0), 0),
            2
          ), 0),
        'ndrToDeliveredPct',
          coalesce(round(
            coalesce(d.ndr_to_delivered_orders, 0)::numeric * 100
            / nullif(coalesce(d.ndr_base_orders, 0), 0),
            2
          ), 0),
        'ndrToRtoPct',
          coalesce(round(
            coalesce(d.ndr_to_rto_orders, 0)::numeric * 100
            / nullif(coalesce(d.ndr_base_orders, 0), 0),
            2
          ), 0),
        'currentOfdPct',
          coalesce(round(
            coalesce(d.current_ofd_orders, 0)::numeric * 100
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
      order by days.day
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
        'orderDate', r.order_date,
        'ofdDate', r.ofd_date,
        'ofdAgentName', r.ofd_agent_name,
        'customerName', r.customer_name,
        'phone', r.phone,
        'paymentMethod', r.payment_method,
        'orderValue', r.order_total,
        'courierService', r.courier_service,
        'awb', r.awb,
        'currentStatus', r.current_status,
        'shopifyStatus', r.shopify_status,
        'cancelledAt', r.cancelled_at,
        'outcome', r.outcome,
        'delivered', r.delivered,
        'ndr', r.ndr,
        'rto', r.rto,
        'currentOfd', r.current_ofd,
        'rtoRecovery', r.rto_recovery
      )
      order by r.ofd_date desc, r.order_id_clean asc
    )
    from rows r
  ), '[]'::jsonb),
  'totalRows', coalesce((select total_rows from total_rows), 0),
  'rowLimit', (select row_limit from params),
  'rowsLimited', coalesce((select total_rows from total_rows), 0) > (select row_limit from params),
  'selectedAgent', (
    select case
      when (select agent_mode from params) = 'AGENT' and t.id is not null
        then jsonb_build_object(
          'id', t.id,
          'name', t.employee_name,
          'tag', t.employee_name
        )
      when (select agent_mode from params) = 'AGENT'
        then jsonb_build_object(
          'id', (select agent_user_id from params),
          'name', 'Selected Agent',
          'tag', 'Selected Agent'
        )
      when (select agent_mode from params) = 'UNASSIGNED'
        then jsonb_build_object(
          'id', null,
          'name', 'Unassigned',
          'tag', 'Unassigned'
        )
      else jsonb_build_object(
        'id', null,
        'name', 'All OFD Cohort Orders',
        'tag', 'All OFD Cohort Orders'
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
