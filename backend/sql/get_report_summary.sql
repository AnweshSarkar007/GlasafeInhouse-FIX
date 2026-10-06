CREATE OR REPLACE FUNCTION public.get_report_summary(p_from_date date, p_to_date date, p_agent_user_id uuid DEFAULT NULL::uuid, p_agent_mode text DEFAULT 'ALL'::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
AS $function$
with active_users as (
  select id, employee_name, user_role, email
  from public.employee_users
  where is_active = true
),
universe as (
  select distinct order_id_clean
  from public.order_journey_logs
  where event_date between p_from_date and p_to_date
),
events as (
  select
    jl.id,
    jl.order_id_clean,
    jl.event_type,
    jl.event_date,
    jl.transition_code,
    jl.source_action_id,
    coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as ts,
    lag(jl.event_type) over (
      partition by jl.order_id_clean
      order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
    ) as prev_event_type
  from public.order_journey_logs jl
  join universe u on u.order_id_clean = jl.order_id_clean
),
attributed as (
  select
    e.*,
    coalesce(
      e.transition_code,
      case
        when e.prev_event_type = 'NDR' and e.event_type = 'DELIVERED' then 'NDR_TO_DELIVERED'
        when e.prev_event_type = 'NDR' and e.event_type = 'RTO' then 'NDR_TO_RTO'
        when e.prev_event_type = 'OFD' and e.event_type = 'DELIVERED' then 'OFD_TO_DELIVERED'
        when e.prev_event_type = 'OFD' and e.event_type = 'NDR' then 'OFD_TO_NDR'
        when e.prev_event_type = 'OFD' and e.event_type = 'RTO' then 'OFD_TO_RTO'
      end
    ) as code,
    au.id as active_agent_id
  from events e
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
  left join active_users au on
    au.id = coalesce(source_log.agent_user_id, timeline_log.agent_user_id)
    or lower(trim(au.employee_name)) = lower(trim(coalesce(source_log.agent_name, timeline_log.agent_name)))
    or lower(trim(au.email)) = lower(trim(coalesce(source_log.agent_name, timeline_log.agent_name)))
  where e.event_date between p_from_date and p_to_date
    and not exists (
      select 1 from public.deleted_journey_events dje
      where dje.order_id_clean = e.order_id_clean
        and dje.event_date = e.event_date
        and dje.event_type = e.event_type
    )
),
filtered as (
  select
    order_id_clean,
    event_type,
    event_date,
    transition_code,
    code,
    active_agent_id
  from attributed a
  where p_agent_mode = 'ALL'
     or (p_agent_mode = 'UNASSIGNED' and a.active_agent_id is null)
     or (p_agent_mode = 'AGENT' and a.active_agent_id = p_agent_user_id)
),
base as (
  select order_id_clean, event_type, event_date, active_agent_id
  from filtered
  where transition_code is null
    and event_type in ('NDR','OFD','RTO')
),
trans as (
  select order_id_clean, event_date, code
  from filtered
  where code is not null
),
totals as (
  select
    count(distinct order_id_clean) filter (where event_type = 'NDR') as total_ndr,
    count(distinct order_id_clean) filter (where event_type = 'OFD') as total_ofd,
    count(distinct order_id_clean) filter (where event_type = 'RTO') as total_rto
  from base
),
tcount as (
  select code, count(distinct order_id_clean) as orders
  from trans
  group by code
),
recovered as (
  select count(distinct order_id_clean) as orders
  from trans
  where code in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')
),
daily as (
  select d::date as day,
    count(distinct order_id_clean) filter (where code='NDR_TO_DELIVERED') as nd,
    count(distinct order_id_clean) filter (where code='NDR_TO_RTO') as nr,
    count(distinct order_id_clean) filter (where code='OFD_TO_DELIVERED') as od,
    count(distinct order_id_clean) filter (where code='OFD_TO_NDR') as on2,
    count(distinct order_id_clean) filter (where code in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')) as rec
  from generate_series(p_from_date, p_to_date, interval '1 day') d
  left join trans on trans.event_date = d::date
  group by d::date
)
select jsonb_build_object(
  'summary', (
    select jsonb_build_object(
      'totalNdr', t.total_ndr,
      'totalOfd', t.total_ofd,
      'totalRto', t.total_rto,
      'rtoRecovery', jsonb_build_object(
        'orders', r.orders,
        'pct', case when t.total_rto = 0 then 0 else round((r.orders::numeric / t.total_rto) * 100, 2) end
      )
    ) from totals t, recovered r
  ),
  'transitions', (
    select coalesce(jsonb_object_agg(code, jsonb_build_object(
      'orders', orders,
      'pct', round((orders::numeric / nullif(
        case when code like 'NDR/_%' escape '/' then (select total_ndr from totals)
             when code like 'OFD/_%' escape '/' then (select total_ofd from totals)
             else (select total_rto from totals) end, 0)) * 100, 2)
    )), '{}'::jsonb)
    from tcount
  ),
  'dailyTrend', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'date', to_char(day,'YYYY-MM-DD'),
      'ndrToDelivered', nd,
      'ndrToRto', nr,
      'ofdToDelivered', od,
      'ofdToNdr', on2,
      'rtoRecovery', rec
    ) order by day), '[]'::jsonb)
    from daily
  )
);
$function$
