-- Optimized NDR/OFD/RTO workspace order listing.
-- Apply manually in Supabase SQL Editor; response contract is unchanged.

drop function if exists public.get_workspace_orders_paginated(text, text, text, integer, text, text, text, text, text, uuid, integer, integer);
drop function if exists public.get_workspace_orders_paginated(text, text, text, integer, text, text, text, text, text, text[], uuid, integer, integer);
drop function if exists public.get_workspace_orders_paginated(text, text, text, integer, text, text, text, text, text, text[], uuid, integer, integer, text, boolean);
drop function if exists public.get_workspace_orders_paginated(text, text, text, integer, text, text, text, text, text, text[], uuid, integer, integer, text);

create or replace function public.get_workspace_orders_paginated(
  p_type text default 'NDR',
  p_search text default '',
  p_payment text default 'ALL',
  p_transit_days integer default null,
  p_previous_ndr text default 'ALL',
  p_ndr_filter text default 'ALL',
  p_rto_journey text default 'ALL',
  p_transition_tag text default 'ALL',
  p_remark text default '',
  p_remarks text[] default null,
  p_current_user_id uuid default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'asc',
  p_courier text default 'ALL'
)
returns jsonb
language sql
stable
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
with params as (
  select
    upper(trim(coalesce(p_type, 'NDR'))) as type,
    trim(coalesce(p_search, '')) as search,
    case when trim(coalesce(p_search, '')) ~ '^#?[0-9]+([[:space:],]+#?[0-9]+)+$'
      then (
        select array_agg(t) filter (where length(t) <= 6)
        from unnest(regexp_split_to_array(regexp_replace(trim(coalesce(p_search, '')), '#', '', 'g'), '[[:space:],]+')) as t
      )
      else null
    end as search_order_ids,
    case when trim(coalesce(p_search, '')) ~ '^#?[0-9]+([[:space:],]+#?[0-9]+)+$'
      then (
        select array_agg(t) filter (where length(t) > 6)
        from unnest(regexp_split_to_array(regexp_replace(trim(coalesce(p_search, '')), '#', '', 'g'), '[[:space:],]+')) as t
      )
      else null
    end as search_awbs,
    upper(trim(coalesce(p_payment, 'ALL'))) as payment,
    upper(trim(coalesce(p_courier, 'ALL'))) as courier,
    p_transit_days as transit_days,
    upper(trim(coalesce(p_previous_ndr, 'ALL'))) as previous_ndr,
    upper(trim(coalesce(p_ndr_filter, 'ALL'))) as ndr_filter,
    upper(trim(coalesce(p_rto_journey, 'ALL'))) as rto_journey,
    upper(trim(coalesce(p_transition_tag, 'ALL'))) as transition_tag,
    upper(trim(coalesce(p_remark, ''))) as remark,
    nullif(array_remove(array(select upper(trim(x)) from unnest(coalesce(p_remarks, '{}'::text[])) as x where nullif(trim(x), '') is not null), ''), '{}'::text[]) as remarks,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 1000) as page_size,
    ((now() at time zone 'Asia/Kolkata')::date) as today_india,
    ((((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata') at time zone 'UTC') as today_start_utc,
    (((((now() at time zone 'Asia/Kolkata')::date + 1)::timestamp at time zone 'Asia/Kolkata')) at time zone 'UTC') as tomorrow_start_utc,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir
),
-- Only filter, summary, visibility and ordering columns survive this scope.
candidate_scope as materialized (
  select
    mo.id,
    mo.order_id_clean,
    mo.order_date,
    mo.transition_tags,
    mo.payment_method,
    mo.transit_days,
    mo.current_status,
    mo.cancelled_at,
    mo.delivered_date,
    mo.assigned_to_user_id,
    mo.cs_remarks,
    mo.ops_remarks,
    mo.cs_notes,
    mo.ops_notes,
    mo.cs_updated_at,
    mo.ops_updated_at,
    mo.rto_awb,
    upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) as normalized_status,
    nullif(trim(coalesce(mo.delivered_date::text, '')), '') is not null as has_delivered_signal,
    upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) in ('READY FOR PICKUP', 'READY TO SHIP', 'SHIPPED', 'IN TRANSIT', 'OUT FOR DELIVERY', 'OFD') as is_transit_case,
    (upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OFD%') as is_ofd_tagged,
    exists (
      select 1 from public.order_journey_logs ojl
      where ojl.order_id_clean = mo.order_id_clean
        and ojl.event_type = 'NDR'
        and ojl.event_date < (select today_india from params)
    ) as had_previous_ndr,
    case
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then
        case when mo.ops_updated_at is not null and (mo.cs_updated_at is null or mo.ops_updated_at >= mo.cs_updated_at) then upper(trim(mo.ops_remarks)) else upper(trim(mo.cs_remarks)) end
      when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then upper(trim(mo.ops_remarks))
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null then upper(trim(mo.cs_remarks))
      else ''
    end as latest_decision,
    case
      when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null and (mo.ops_updated_at is null or mo.ops_updated_at < p.today_start_utc) then true
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and (mo.cs_updated_at is null or mo.cs_updated_at < p.today_start_utc) then true
      else false
    end as is_action_taken_ndr,
    case
      when p.type = 'SEARCH' then mo.last_action_at >= p.today_start_utc and mo.last_action_at < p.tomorrow_start_utc
      else exists (
        select 1 from public.order_logs ol
        where ol.order_id_clean = mo.order_id_clean
          and ol.queue_type = p.type
          and ol.created_at >= p.today_start_utc
          and ol.created_at < p.tomorrow_start_utc
      )
    end as done_today
  from public.master_orders mo
  cross join params p
  where
    (
      p.type = 'SEARCH'
      or (p.type = 'NDR' and upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%NDR%' and mo.delivered_date is null and mo.cancelled_at is null)
      or (p.type = 'OFD' and upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) in ('OUT FOR DELIVERY', 'OFD') and mo.delivered_date is null and mo.cancelled_at is null)
      or (p.type = 'RTO' and (upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%RTO%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%RETURNING%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%RETURNED%'))
    )
    and not (mo.delivered_date is not null and p.type in ('NDR', 'OFD'))
    and (p.type <> 'RTO' or (not (upper(trim(coalesce(mo.payment_method, ''))) = 'COD' and mo.cancelled_at is not null) and (case when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then case when mo.ops_updated_at is not null and (mo.cs_updated_at is null or mo.ops_updated_at >= mo.cs_updated_at) then upper(trim(mo.ops_remarks)) else upper(trim(mo.cs_remarks)) end when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then upper(trim(mo.ops_remarks)) when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null then upper(trim(mo.cs_remarks)) else '' end) not in ('NEW ORDER CREATED', 'REFUND', 'CUSTOMER DENIED', 'DO NOT REDISPATCH') and ((case when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then case when mo.ops_updated_at is not null and (mo.cs_updated_at is null or mo.ops_updated_at >= mo.cs_updated_at) then upper(trim(mo.ops_remarks)) else upper(trim(mo.cs_remarks)) end when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then upper(trim(mo.ops_remarks)) when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null then upper(trim(mo.cs_remarks)) else '' end) <> 'MANUALLY DISPATCHED' or mo.rto_awb is null)))
    and (
      p.search = ''
      or (p.search_order_ids is not null and regexp_replace(coalesce(mo.order_id_clean, ''), '^#', '') = any(p.search_order_ids))
      or (p.search_awbs is not null and coalesce(mo.awb, '') = any(p.search_awbs))
      or (p.search_order_ids is null and p.search_awbs is null and (mo.order_id_clean ilike '%' || p.search || '%' or mo.order_id ilike '%' || p.search || '%' or mo.customer_name ilike '%' || p.search || '%' or mo.phone ilike '%' || p.search || '%' or mo.awb ilike '%' || p.search || '%'))
    )
    and (p.payment = 'ALL' or (p.payment = 'COD' and upper(trim(coalesce(mo.payment_method, ''))) = 'COD') or (p.payment = 'PREPAID' and upper(trim(coalesce(mo.payment_method, ''))) = 'PREPAID') or (p.payment = 'UNDEFINED' and upper(trim(coalesce(mo.payment_method, ''))) not in ('COD', 'PREPAID')))
    and (p.courier = 'ALL' or upper(trim(coalesce(mo.courier_service, ''))) = p.courier)
    and ((p.transit_days is null and (p.type <> 'RTO' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%IN TRANSIT%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%RETURNING%')) or (p.type in ('NDR', 'OFD') and mo.transit_days > p.transit_days) or (p.type = 'RTO' and mo.transit_days > p.transit_days and (upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%IN TRANSIT%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%RETURNING%')) or (p.type = 'SEARCH' and upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) in ('READY FOR PICKUP', 'READY TO SHIP', 'SHIPPED', 'IN TRANSIT', 'OUT FOR DELIVERY', 'OFD') and mo.transit_days > p.transit_days))
    and (p.type <> 'NDR' or p.ndr_filter = 'ALL' or (p.ndr_filter = 'FRESH_NDR' and not (nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null and (mo.ops_updated_at is null or mo.ops_updated_at < p.today_start_utc) or nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and (mo.cs_updated_at is null or mo.cs_updated_at < p.today_start_utc))) or (p.ndr_filter = 'ACTION_TAKEN' and (nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null and (mo.ops_updated_at is null or mo.ops_updated_at < p.today_start_utc) or nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null and (mo.cs_updated_at is null or mo.cs_updated_at < p.today_start_utc))) or (p.ndr_filter = 'WITHOUT_OFD' and not (upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OFD%')) or (p.ndr_filter = 'ONLY_OFD' and (upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%' or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OFD%')))
    and (p.type <> 'OFD' or p.previous_ndr = 'ALL' or (p.previous_ndr = 'PREVIOUS_NDR' and exists (select 1 from public.order_journey_logs x where x.order_id_clean = mo.order_id_clean and x.event_type = 'NDR' and x.event_date < (select today_india from params))) or (p.previous_ndr = 'FRESH_OFD' and not exists (select 1 from public.order_journey_logs x where x.order_id_clean = mo.order_id_clean and x.event_type = 'NDR' and x.event_date < (select today_india from params))))
    and (p.rto_journey = 'ALL' or (p.rto_journey = 'NDR_TO_RTO' and coalesce(mo.transition_tags, '{}') @> array['NDR_TO_RTO']::text[]) or (p.rto_journey = 'DIRECT_RTO' and not (coalesce(mo.transition_tags, '{}') @> array['NDR_TO_RTO']::text[])))
    and (p.transition_tag = 'ALL' or coalesce(mo.transition_tags, '{}') @> array[p.transition_tag]::text[])
    and ((p.remark = '' and p.remarks is null) or (p.remark <> '' and (upper(trim(coalesce(mo.cs_remarks, ''))) = p.remark or upper(trim(coalesce(mo.ops_remarks, ''))) = p.remark or upper(trim(coalesce(mo.cs_notes, ''))) = p.remark or upper(trim(coalesce(mo.ops_notes, ''))) = p.remark)) or (p.remarks is not null and (upper(trim(coalesce(mo.cs_remarks, ''))) = any(p.remarks) or upper(trim(coalesce(mo.ops_remarks, ''))) = any(p.remarks) or upper(trim(coalesce(mo.cs_notes, ''))) = any(p.remarks) or upper(trim(coalesce(mo.ops_notes, ''))) = any(p.remarks))))
),
team_scope as materialized (
  select * from candidate_scope
),
stats as (
  select count(*)::integer as team_visible_count, count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'COD')::integer as cod_count, count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'PREPAID')::integer as prepaid_count, count(*) filter (where done_today)::integer as completed_count from team_scope
),
visible_scope as materialized (
  select t.* from team_scope t cross join params p where p.current_user_id is null or t.assigned_to_user_id is null or t.assigned_to_user_id = p.current_user_id
),
total as (select count(*)::integer as total_count from visible_scope),
paged_ids as (
  select v.id, v.order_id_clean, v.order_date, v.done_today
  from visible_scope v cross join params p
  order by v.done_today asc, case when p.sort_dir = 'asc' then v.order_date end asc nulls last, case when p.sort_dir = 'desc' then v.order_date end desc nulls last, v.id asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
),
paged as (
  select mo.*, pi.done_today, pi.had_previous_ndr, pi.is_action_taken_ndr, pi.normalized_status
  from paged_ids ids
  join team_scope pi on pi.id = ids.id
  join public.master_orders mo on mo.id = ids.id
)
select jsonb_build_object(
  'totalCount', (select total_count from total),
  'stats', jsonb_build_object('totalMatchingCount', s.team_visible_count, 'visibleCount', s.team_visible_count, 'teamVisibleCount', s.team_visible_count, 'codCount', s.cod_count, 'prepaidCount', s.prepaid_count, 'completedCount', s.completed_count),
  'data', coalesce((select jsonb_agg(jsonb_build_object(
    'id', p.id, 'order_id_clean', p.order_id_clean, 'order_id', p.order_id, 'order_date', p.order_date, 'pickup_date', p.pickup_date, 'transit_days', p.transit_days, 'customer_name', p.customer_name, 'phone', p.phone, 'payment_method', p.payment_method, 'city', p.city, 'state', p.state, 'pincode', p.pincode, 'order_total', p.order_total, 'shopify_status', p.shopify_status, 'cancelled_at', p.cancelled_at, 'tracking_link', p.tracking_link, 'courier_service', p.courier_service, 'awb', p.awb, 'current_status', p.current_status, 'assigned_to_user_id', p.assigned_to_user_id, 'assigned_to_name', p.assigned_to_name, 'attempt_count', coalesce(p.attempt_count, 0), 'dispatch_count', coalesce(p.dispatch_count, 0), 'ops_agent', p.ops_agent, 'ops_remarks', p.ops_remarks, 'ops_notes', p.ops_notes, 'ops_updated_at', p.ops_updated_at, 'cs_agent', p.cs_agent, 'cs_remarks', p.cs_remarks, 'cs_notes', p.cs_notes, 'cs_updated_at', p.cs_updated_at, 'rto_redispatch_date', p.rto_redispatch_date, 'rto_manual_dispatch_date', p.rto_manual_dispatch_date, 'rto_courier_partner', p.rto_courier_partner, 'rto_awb', p.rto_awb, 'rto_updated_at', p.rto_updated_at, 'last_action_by', p.last_action_by, 'last_action_at', p.last_action_at, 'done_today', p.done_today, 'created_at', p.created_at, 'updated_at', p.updated_at, 'transition_tags', coalesce(p.transition_tags, '{}'::text[]), 'had_previous_ndr', p.had_previous_ndr, 'ndr_display_label', case when p.normalized_status like '%NDR%' and coalesce(p.attempt_count, 0) > 0 then 'NDR - ' || coalesce(p.attempt_count, 0)::text when p.normalized_status like '%NDR%' then 'NDR' else null end, 'show_ofd_tag', upper(replace(trim(coalesce(p.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%' or upper(replace(trim(coalesce(p.current_status, '')), '_', ' ')) like '%OFD%', 'is_action_taken_ndr', p.is_action_taken_ndr
  ) order by p.done_today asc, case when (select sort_dir from params) = 'asc' then p.order_date end asc nulls last, case when (select sort_dir from params) = 'desc' then p.order_date end desc nulls last, p.id asc) from paged p), '[]'::jsonb)
)
from stats s;
$function$;

notify pgrst, 'reload schema';
