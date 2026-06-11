-- Split report RPCs for faster page loading and active-user-only Agent Performance.
-- Run in Supabase after report snapshot/attribution migrations.

create or replace function public.get_report_summary(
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
with active_users as (
  select id, employee_name, user_role, email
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
      and (ol.created_at + interval '5 hours 30 minutes')::date = e.event_date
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
$$;

create or replace function public.get_agent_performance_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL'
)
returns table (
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
language sql
stable
security definer
as $$
with active_users as (
  select id, employee_name, user_role, email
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
    au.id as active_agent_id,
    au.employee_name as active_agent_name,
    au.user_role as active_agent_role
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
      and (ol.created_at + interval '5 hours 30 minutes')::date = e.event_date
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
    transition_code,
    kind,
    active_agent_id,
    active_agent_name,
    active_agent_role
  from attributed a
  where p_agent_mode = 'ALL'
     or (p_agent_mode = 'UNASSIGNED' and a.active_agent_id is null)
     or (p_agent_mode = 'AGENT' and a.active_agent_id = p_agent_user_id)
),
facts as (
  select
    coalesce(active_agent_id::text, 'UNASSIGNED') as agent_key,
    coalesce(active_agent_name, 'Unassigned / System') as display_name,
    coalesce(active_agent_role, '-') as display_role,
    order_id_clean,
    event_type as kind
  from filtered
  where transition_code is null
    and event_type in ('NDR','OFD','RTO')
  union all
  select
    coalesce(active_agent_id::text, 'UNASSIGNED') as agent_key,
    coalesce(active_agent_name, 'Unassigned / System') as display_name,
    coalesce(active_agent_role, '-') as display_role,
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
    count(distinct order_id_clean) filter (where kind='NDR') as total_ndr,
    count(distinct order_id_clean) filter (where kind='NDR_TO_DELIVERED') as ndr_delivered,
    count(distinct order_id_clean) filter (where kind='NDR_TO_RTO') as ndr_rto,
    count(distinct order_id_clean) filter (where kind='OFD') as total_ofd,
    count(distinct order_id_clean) filter (where kind='OFD_TO_DELIVERED') as ofd_delivered,
    count(distinct order_id_clean) filter (where kind='OFD_TO_NDR') as ofd_ndr,
    count(distinct order_id_clean) filter (where kind='OFD_TO_RTO') as ofd_rto,
    count(distinct order_id_clean) filter (where kind='RTO') as total_rto,
    count(distinct order_id_clean) filter (where kind='RTO_TO_MANUAL_DISPATCH') as rto_manual_dispatch,
    count(distinct order_id_clean) filter (where kind='RTO_TO_NEW_ORDER_CREATED') as rto_new_order,
    count(distinct order_id_clean) filter (where kind in ('RTO_TO_MANUAL_DISPATCH','RTO_TO_NEW_ORDER_CREATED')) as rto_recovery
  from facts
  group by agent_key
)
select
  agent_key,
  display_name,
  display_role,
  false,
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
  case when total_rto = 0 then 0 else round((rto_recovery::numeric / total_rto) * 100, 2) end
from agg
where (total_ndr + total_ofd + total_rto + ndr_delivered + ndr_rto + ofd_delivered + ofd_ndr + ofd_rto + rto_manual_dispatch + rto_new_order) > 0
order by (total_ndr + total_ofd + total_rto) desc, display_name;
$$;

create or replace function public.get_recent_transitions_report(
  p_from_date date,
  p_to_date date,
  p_agent_user_id uuid default null,
  p_agent_mode text default 'ALL',
  p_limit integer default 50
)
returns table (
  date text,
  order_id text,
  agent text,
  previous_stage text,
  current_stage text,
  transition text,
  awb text,
  order_value numeric
)
language sql
stable
security definer
as $$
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
      and (ol.created_at + interval '5 hours 30 minutes')::date = e.event_date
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
$$;

notify pgrst, 'reload schema';
