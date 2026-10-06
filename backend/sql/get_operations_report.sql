-- Operations Performance Report (single JSON payload).
--
-- Reporting date = order_journey_logs.event_date (NOT Shopify order date);
-- transition_at is used for ordering. All counts are DISTINCT order_id_clean.
-- Asia/Kolkata throughout. The endpoint falls back to a Node engine if this
-- function is absent or errors, so both paths return the same JSON shape.
--
-- Run AFTER the snapshot/attribution migrations and the transition backfill.

create or replace function public.get_operations_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL',
  p_preview_page integer default 1,
  p_preview_page_size integer default 50
)
returns jsonb
language plpgsql
-- VOLATILE (default): the function creates ON COMMIT DROP temp tables, which is
-- not permitted in a STABLE/IMMUTABLE function.
security definer
as $$
declare
  v_result jsonb;
  v_preview_page integer := greatest(coalesce(p_preview_page, 1), 1);
  v_preview_page_size integer := least(greatest(coalesce(p_preview_page_size, 50), 1), 100);
begin
  -- Orders that have any event in range define the universe.
  create temporary table _universe on commit drop as
    select distinct order_id_clean
    from public.order_journey_logs
    where event_date between p_from_date and p_to_date;

  -- All events for those orders, with the immediately-preceding event type.
  create temporary table _events on commit drop as
    select
      jl.id, jl.order_id_clean, jl.event_type, jl.event_date,
      jl.transition_code, jl.source_action_id, jl.awb, jl.order_value,
      coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as ts,
      lag(jl.event_type) over w as prev_event_type
    from public.order_journey_logs jl
    join _universe u on u.order_id_clean = jl.order_id_clean
    window w as (
      partition by jl.order_id_clean
      order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
    );

  -- Resolve each event's transition code (stored manual code or derived auto code).
  create temporary table _trans on commit drop as
    select
      e.*,
      coalesce(
        e.transition_code,
        case
          when e.prev_event_type = 'NDR' and e.event_type = 'DELIVERED' then 'NDR_TO_DELIVERED'
          when e.prev_event_type = 'NDR' and e.event_type = 'RTO'       then 'NDR_TO_RTO'
          when e.prev_event_type = 'OFD' and e.event_type = 'DELIVERED' then 'OFD_TO_DELIVERED'
          when e.prev_event_type = 'OFD' and e.event_type = 'NDR'       then 'OFD_TO_NDR'
          when e.prev_event_type = 'OFD' and e.event_type = 'RTO'       then 'OFD_TO_RTO'
        end
      ) as code,
      coalesce(source_log.agent_user_id, timeline_log.agent_user_id) as attr_user_id,
      coalesce(source_log.agent_name, timeline_log.agent_name) as attr_name
    from _events e
    left join lateral (
      select ol.agent_user_id, ol.agent_name
      from public.order_logs ol
      where e.source_action_id is not null
        and ol.action_id = e.source_action_id
      order by ol.created_at
      limit 1
    ) source_log on true
    left join lateral (
      select ol.agent_user_id, ol.agent_name
      from public.order_logs ol
      where e.source_action_id is null
        and ol.order_id_clean = e.order_id_clean
        and ((ol.created_at at time zone 'UTC') at time zone 'Asia/Kolkata')::date = e.event_date
      order by ol.created_at desc, ol.id desc
      limit 1
    ) timeline_log on true
    where e.event_date between p_from_date and p_to_date
      and not exists (
        select 1 from public.deleted_journey_events dje
        where dje.order_id_clean = e.order_id_clean
          and dje.event_date = e.event_date
          and dje.event_type = e.event_type
      );

  -- Base arrivals (NDR/OFD/RTO with no transition code), in range, attributed.
  create temporary table _base on commit drop as
    select
      e.order_id_clean, e.event_type, e.event_date,
      timeline_log.agent_user_id as attr_user_id,
      timeline_log.agent_name as attr_name
    from _events e
    left join lateral (
      select ol.agent_user_id, ol.agent_name
      from public.order_logs ol
      where ol.order_id_clean = e.order_id_clean
        and ((ol.created_at at time zone 'UTC') at time zone 'Asia/Kolkata')::date = e.event_date
      order by ol.created_at desc, ol.id desc
      limit 1
    ) timeline_log on true
    where e.event_date between p_from_date and p_to_date
      and e.transition_code is null
      and e.event_type in ('NDR','OFD','RTO');

  with
  -- agent-filter predicate helpers
  fb as (
    select b.order_id_clean, b.event_type, b.event_date, b.attr_user_id, b.attr_name
    from _base b
    left join public.employee_users au on au.is_active = true and (
      au.id = b.attr_user_id
      or lower(trim(au.employee_name)) = lower(trim(b.attr_name))
      or lower(trim(au.email)) = lower(trim(b.attr_name))
    )
    where p_agent_mode = 'ALL'
       or (p_agent_mode = 'UNASSIGNED' and au.id is null)
       or (p_agent_mode = 'AGENT' and au.id = p_agent_user_id)
  ),
  ft as (
    select
      t.id,
      t.order_id_clean,
      t.event_type,
      t.event_date,
      t.transition_code,
      t.source_action_id,
      t.awb,
      t.order_value,
      t.ts,
      t.prev_event_type,
      t.code,
      t.attr_user_id,
      t.attr_name
    from _trans t
    left join public.employee_users au on au.is_active = true and (
      au.id = t.attr_user_id
      or lower(trim(au.employee_name)) = lower(trim(t.attr_name))
      or lower(trim(au.email)) = lower(trim(t.attr_name))
    )
    where t.code is not null
      and (p_agent_mode = 'ALL'
        or (p_agent_mode = 'UNASSIGNED' and au.id is null)
        or (p_agent_mode = 'AGENT' and au.id = p_agent_user_id))
  ),
  totals as (
    select
      count(distinct order_id_clean) filter (where event_type='NDR') as total_ndr,
      count(distinct order_id_clean) filter (where event_type='OFD') as total_ofd,
      count(distinct order_id_clean) filter (where event_type='RTO') as total_rto
    from fb
  ),
  tcount as (
    select code, count(distinct order_id_clean) as orders
    from ft group by code
  ),
  recovered as (
    select count(distinct order_id_clean) as orders
    from ft where code in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')
  ),
  daily as (
    select d::date as day,
      count(distinct order_id_clean) filter (where code='NDR_TO_DELIVERED') as nd,
      count(distinct order_id_clean) filter (where code='NDR_TO_RTO') as nr,
      count(distinct order_id_clean) filter (where code='OFD_TO_DELIVERED') as od,
      count(distinct order_id_clean) filter (where code='OFD_TO_NDR') as on2,
      count(distinct order_id_clean) filter (where code in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')) as rec
    from generate_series(p_from_date, p_to_date, interval '1 day') d
    left join ft on ft.event_date = d::date
    group by d::date order by d::date
  ),
  agent as (
    select
      coalesce(au.id::text, 'UNASSIGNED') as agent_key,
      max(coalesce(au.employee_name, 'Unassigned / System')) as agent_name,
      au.id as attr_user_id,
      count(distinct order_id_clean) filter (where kind='NDR') as total_ndr,
      count(distinct order_id_clean) filter (where kind='OFD') as total_ofd,
      count(distinct order_id_clean) filter (where kind='RTO') as total_rto,
      count(distinct order_id_clean) filter (where kind='NDR_TO_DELIVERED') as ndr_delivered,
      count(distinct order_id_clean) filter (where kind='NDR_TO_RTO') as ndr_rto,
      count(distinct order_id_clean) filter (where kind='OFD_TO_DELIVERED') as ofd_delivered,
      count(distinct order_id_clean) filter (where kind='OFD_TO_NDR') as ofd_ndr,
      count(distinct order_id_clean) filter (where kind='OFD_TO_RTO') as ofd_rto,
      count(distinct order_id_clean) filter (where kind='RTO_TO_MANUAL_DISPATCH') as rto_manual,
      count(distinct order_id_clean) filter (where kind='RTO_TO_NEW_ORDER_CREATED') as rto_new,
      count(distinct order_id_clean) filter (where kind in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')) as recovered
    from (
      select order_id_clean, event_type as kind, attr_user_id, attr_name from _base
      union all
      select order_id_clean, code as kind, attr_user_id, attr_name from _trans where code is not null
    ) x
    left join public.employee_users au on au.is_active = true and (
      au.id = x.attr_user_id
      or lower(trim(au.employee_name)) = lower(trim(x.attr_name))
      or lower(trim(au.email)) = lower(trim(x.attr_name))
    )
    group by coalesce(au.id::text, 'UNASSIGNED'), au.id
  ),
  recent as (
    select t.event_date, t.order_id_clean, t.code, t.attr_user_id, t.attr_name, t.awb, t.order_value, t.prev_event_type, t.event_type, t.ts
    from ft t
    order by t.ts desc
    limit v_preview_page_size
    offset (v_preview_page - 1) * v_preview_page_size
  )
  select jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'totalNdr', t.total_ndr, 'totalOfd', t.total_ofd, 'totalRto', t.total_rto,
        'rtoRecovery', jsonb_build_object('orders', r.orders,
          'pct', case when t.total_rto = 0 then 0 else round((r.orders::numeric / t.total_rto) * 100, 2) end)
      ) from totals t, recovered r
    ),
    'transitions', (
      select coalesce(jsonb_object_agg(code, jsonb_build_object('orders', orders, 'pct',
        round((orders::numeric / nullif(
          case when code like 'NDR/_%' escape '/' then (select total_ndr from totals)
               when code like 'OFD/_%' escape '/' then (select total_ofd from totals)
               else (select total_rto from totals) end, 0)) * 100, 2))), '{}'::jsonb)
      from tcount
    ),
    'dailyTrend', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', to_char(day,'YYYY-MM-DD'),
        'ndrToDelivered', nd, 'ndrToRto', nr, 'ofdToDelivered', od, 'ofdToNdr', on2, 'rtoRecovery', rec
      ) order by day), '[]'::jsonb) from daily
    ),
    'agentPerformance', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'agentId', a.agent_key, 'agentName', a.agent_name,
        'role', coalesce(e.user_role, '-'),
        'inactive', coalesce(not e.is_active, a.attr_user_id is not null or false),
        'totalNdr', total_ndr, 'ndrDelivered', ndr_delivered, 'ndrRto', ndr_rto,
        'totalOfd', total_ofd, 'ofdDelivered', ofd_delivered, 'ofdNdr', ofd_ndr, 'ofdRto', ofd_rto,
        'totalRto', total_rto, 'rtoManualDispatch', rto_manual, 'rtoNewOrder', rto_new,
        'rtoRecovery', recovered,
        'recoveryPct', case when total_rto=0 then 0 else round((recovered::numeric/total_rto)*100,2) end
      ) order by (total_ndr+total_ofd+total_rto) desc), '[]'::jsonb)
      from agent a
      left join public.employee_users e on e.id = a.attr_user_id
    ),
    'recentTransitions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', to_char(recent.event_date,'YYYY-MM-DD'),
        'orderId', coalesce(mo.order_id, '#'||recent.order_id_clean),
        'agent', coalesce(au.employee_name, 'Unassigned / System'),
        'previousStage', coalesce(prev_event_type, '-'),
        'currentStage', event_type,
        'transition', code,
        'awb', coalesce(awb, ''),
        'orderValue', order_value
      ) order by ts desc), '[]'::jsonb)
      from recent
      left join public.master_orders mo on mo.order_id_clean = recent.order_id_clean
      left join public.employee_users au on au.is_active = true and (
        au.id = recent.attr_user_id
        or lower(trim(au.employee_name)) = lower(trim(recent.attr_name))
        or lower(trim(au.email)) = lower(trim(recent.attr_name))
      )
    )
  ) into v_result;

  return v_result;
end;
$$;

notify pgrst, 'reload schema';
