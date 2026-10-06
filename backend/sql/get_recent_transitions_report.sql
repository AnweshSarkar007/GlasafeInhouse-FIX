CREATE OR REPLACE FUNCTION public.get_recent_transitions_report(p_from_date date, p_to_date date, p_agent_user_id uuid DEFAULT NULL::uuid, p_agent_mode text DEFAULT 'ALL'::text, p_limit integer DEFAULT 50)
 RETURNS TABLE(date text, order_id text, agent text, previous_stage text, current_stage text, transition text, awb text, order_value numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
AS $function$
with active_users as (
  select id, employee_name, email
  from public.employee_users
  where is_active = true
),
events as (
  select
    jl.id,
    jl.order_id_clean,
    jl.event_type,
    jl.event_date,
    jl.transition_code,
    jl.source_action_id,
    jl.awb,
    jl.order_value,
    coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as ts,
    lag(jl.event_type) over (
      partition by jl.order_id_clean
      order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
    ) as prev_event_type
  from public.order_journey_logs jl
  where exists (
    select 1
    from public.order_journey_logs in_range
    where in_range.order_id_clean = jl.order_id_clean
      and in_range.event_date between p_from_date and p_to_date
  )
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
    au.id as active_agent_id,
    au.employee_name as active_agent_name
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
    awb,
    order_value,
    ts,
    prev_event_type,
    code,
    active_agent_id,
    active_agent_name
  from attributed a
  where a.code is not null
    and (p_agent_mode = 'ALL'
      or (p_agent_mode = 'UNASSIGNED' and a.active_agent_id is null)
      or (p_agent_mode = 'AGENT' and a.active_agent_id = p_agent_user_id))
)
select
  to_char(f.event_date, 'YYYY-MM-DD') as date,
  coalesce(mo.order_id, '#' || f.order_id_clean) as order_id,
  coalesce(f.active_agent_name, 'Unassigned / System') as agent,
  coalesce(f.prev_event_type, '-') as previous_stage,
  f.event_type as current_stage,
  f.code as transition,
  coalesce(f.awb, mo.awb, '') as awb,
  f.order_value as order_value
from filtered f
left join public.master_orders mo on mo.order_id_clean = f.order_id_clean
order by f.ts desc
limit least(greatest(coalesce(p_limit, 50), 1), 50);
$function$
