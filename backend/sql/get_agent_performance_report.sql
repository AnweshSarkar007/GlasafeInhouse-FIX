CREATE OR REPLACE FUNCTION public.get_agent_performance_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid DEFAULT NULL::uuid,
  p_agent_mode text DEFAULT 'ALL'::text
)
RETURNS TABLE(
  agent_id text,
  agent_name text,
  role text,
  inactive boolean,
  total_ndr integer,
  ndr_delivered integer,
  ndr_rto integer,
  total_ofd integer,
  ofd_delivered integer,
  ofd_ndr integer,
  ofd_rto integer,
  total_rto integer,
  rto_manual_dispatch integer,
  rto_new_order integer,
  rto_recovery integer,
  recovery_pct numeric
)
LANGUAGE sql
STABLE SECURITY DEFINER
AS $function$
with employee_directory as (
  select id, employee_name, user_role, email, is_active
  from public.employee_users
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
  where exists (
    select 1
    from public.order_journey_logs in_range
    where in_range.order_id_clean = jl.order_id_clean
      and in_range.event_date between p_from_date and p_to_date
  )
),
attributed as (
  select
    e.order_id_clean,
    e.event_type,
    e.event_date,
    e.transition_code,
    coalesce(
      e.transition_code,
      case
        when e.prev_event_type = 'NDR' and e.event_type = 'DELIVERED' then 'NDR_TO_DELIVERED'
        when e.prev_event_type = 'NDR' and e.event_type = 'RTO' then 'NDR_TO_RTO'
        when e.prev_event_type = 'OFD' and e.event_type = 'DELIVERED' then 'OFD_TO_DELIVERED'
        when e.prev_event_type = 'OFD' and e.event_type = 'NDR' then 'OFD_TO_NDR'
        when e.prev_event_type = 'OFD' and e.event_type = 'RTO' then 'OFD_TO_RTO'
      end
    ) as kind,
    coalesce(
      directory_user.id,
      source_log.agent_user_id,
      matched_log.agent_user_id,
      timeline_log.agent_user_id
    ) as resolved_agent_id,
    coalesce(
      nullif(trim(directory_user.employee_name), ''),
      nullif(trim(source_log.agent_name), ''),
      nullif(trim(matched_log.agent_name), ''),
      nullif(trim(timeline_log.agent_name), '')
    ) as resolved_agent_name,
    coalesce(
      nullif(trim(directory_user.user_role), ''),
      nullif(trim(source_log.agent_role), ''),
      nullif(trim(matched_log.agent_role), ''),
      nullif(trim(timeline_log.agent_role), '')
    ) as resolved_agent_role,
    case
      when coalesce(
        source_log.agent_user_id,
        matched_log.agent_user_id,
        timeline_log.agent_user_id
      ) is null
       and coalesce(
         nullif(trim(source_log.agent_name), ''),
         nullif(trim(matched_log.agent_name), ''),
         nullif(trim(timeline_log.agent_name), '')
       ) is null
      then null
      else coalesce(not directory_user.is_active, false)
    end as resolved_inactive
  from events e
  left join lateral (
    select
      ol.action_id,
      ol.agent_user_id,
      ol.agent_name,
      ol.agent_role
    from public.order_logs ol
    where e.source_action_id is not null
      and ol.action_id = e.source_action_id
    order by ol.created_at, ol.id
    limit 1
  ) source_log on true
  left join lateral (
    select
      ol.action_id,
      ol.agent_user_id,
      ol.agent_name,
      ol.agent_role
    from public.order_logs ol
    where e.source_action_id is null
      and ol.order_id_clean = e.order_id_clean
      and ((ol.created_at at time zone 'UTC') at time zone 'Asia/Kolkata')::date = e.event_date
    order by
      case
        when nullif(upper(trim(ol.queue_type)), '') = nullif(
          upper(trim(
            case
              when e.event_type in ('RTO_MANUAL_DISPATCH', 'RTO_NEW_ORDER_CREATED') then 'RTO'
              else e.event_type
            end
          )),
          ''
        ) then 0
        when ol.queue_type is null or trim(ol.queue_type) = '' then 1
        else 2
      end,
      ol.created_at desc,
      ol.id desc
    limit 1
  ) matched_log on true
  left join lateral (
    select
      ol.agent_user_id,
      ol.agent_name,
      ol.agent_role
    from public.order_logs ol
    where e.source_action_id is null
      and matched_log.action_id is null
      and ol.order_id_clean = e.order_id_clean
      and ((ol.created_at at time zone 'UTC') at time zone 'Asia/Kolkata')::date = e.event_date
    order by ol.created_at desc, ol.id desc
    limit 1
  ) timeline_log on true
  left join lateral (
    select
      eu.id,
      eu.employee_name,
      eu.user_role,
      eu.is_active
    from employee_directory eu
    where eu.id = coalesce(
        source_log.agent_user_id,
        matched_log.agent_user_id,
        timeline_log.agent_user_id
      )
      or lower(trim(eu.employee_name)) = lower(trim(coalesce(
        source_log.agent_name,
        matched_log.agent_name,
        timeline_log.agent_name
      )))
      or lower(trim(eu.email)) = lower(trim(coalesce(
        source_log.agent_name,
        matched_log.agent_name,
        timeline_log.agent_name
      )))
    order by
      case
        when eu.id = coalesce(
          source_log.agent_user_id,
          matched_log.agent_user_id,
          timeline_log.agent_user_id
        ) then 0
        when lower(trim(eu.employee_name)) = lower(trim(coalesce(
          source_log.agent_name,
          matched_log.agent_name,
          timeline_log.agent_name
        ))) then 1
        else 2
      end,
      eu.is_active desc,
      eu.id
    limit 1
  ) directory_user on true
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
    transition_code,
    kind,
    resolved_agent_id,
    resolved_agent_name,
    resolved_agent_role,
    coalesce(resolved_inactive, false) as resolved_inactive
  from attributed a
  where p_agent_mode = 'ALL'
     or (
       p_agent_mode = 'UNASSIGNED'
       and a.resolved_agent_id is null
       and nullif(trim(a.resolved_agent_name), '') is null
     )
     or (p_agent_mode = 'AGENT' and a.resolved_agent_id = p_agent_user_id)
),
facts as (
  select
    case
      when resolved_agent_id is not null then resolved_agent_id::text
      when nullif(trim(resolved_agent_name), '') is not null
        then 'NAME:' || lower(trim(resolved_agent_name))
      else 'UNASSIGNED'
    end as agent_key,
    coalesce(nullif(trim(resolved_agent_name), ''), 'Unassigned / System') as display_name,
    coalesce(nullif(trim(resolved_agent_role), ''), '-') as display_role,
    resolved_inactive as inactive,
    order_id_clean,
    event_type as kind
  from filtered
  where transition_code is null
    and event_type in ('NDR', 'OFD', 'RTO')
  union all
  select
    case
      when resolved_agent_id is not null then resolved_agent_id::text
      when nullif(trim(resolved_agent_name), '') is not null
        then 'NAME:' || lower(trim(resolved_agent_name))
      else 'UNASSIGNED'
    end as agent_key,
    coalesce(nullif(trim(resolved_agent_name), ''), 'Unassigned / System') as display_name,
    coalesce(nullif(trim(resolved_agent_role), ''), '-') as display_role,
    resolved_inactive as inactive,
    order_id_clean,
    kind
  from filtered
  where kind is not null
),
agg as (
  select
    agent_key,
    max(display_name) as display_name,
    max(display_role) as display_role,
    bool_or(inactive) as inactive,
    count(distinct order_id_clean) filter (where kind = 'NDR') as total_ndr,
    count(distinct order_id_clean) filter (where kind = 'NDR_TO_DELIVERED') as ndr_delivered,
    count(distinct order_id_clean) filter (where kind = 'NDR_TO_RTO') as ndr_rto,
    count(distinct order_id_clean) filter (where kind = 'OFD') as total_ofd,
    count(distinct order_id_clean) filter (where kind = 'OFD_TO_DELIVERED') as ofd_delivered,
    count(distinct order_id_clean) filter (where kind = 'OFD_TO_NDR') as ofd_ndr,
    count(distinct order_id_clean) filter (where kind = 'OFD_TO_RTO') as ofd_rto,
    count(distinct order_id_clean) filter (where kind = 'RTO') as total_rto,
    count(distinct order_id_clean) filter (where kind = 'RTO_TO_MANUAL_DISPATCH') as rto_manual_dispatch,
    count(distinct order_id_clean) filter (where kind = 'RTO_TO_NEW_ORDER_CREATED') as rto_new_order,
    count(distinct order_id_clean) filter (
      where kind in ('RTO_TO_MANUAL_DISPATCH', 'RTO_TO_NEW_ORDER_CREATED')
    ) as rto_recovery
  from facts
  group by agent_key
)
select
  agent_key,
  display_name,
  display_role,
  inactive,
  total_ndr::integer,
  ndr_delivered::integer,
  ndr_rto::integer,
  total_ofd::integer,
  ofd_delivered::integer,
  ofd_ndr::integer,
  ofd_rto::integer,
  total_rto::integer,
  rto_manual_dispatch::integer,
  rto_new_order::integer,
  rto_recovery::integer,
  case
    when total_rto = 0 then 0
    else round((rto_recovery::numeric / total_rto) * 100, 2)
  end
from agg
where (
  total_ndr + total_ofd + total_rto + ndr_delivered + ndr_rto
  + ofd_delivered + ofd_ndr + ofd_rto + rto_manual_dispatch + rto_new_order
) > 0
order by (total_ndr + total_ofd + total_rto) desc, display_name;
$function$
