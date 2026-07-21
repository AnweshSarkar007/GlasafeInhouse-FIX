drop function if exists public.get_workspace_orders_paginated(
  text, text, text, integer, text, text, text, text, text, uuid, integer, integer
);

drop function if exists public.get_workspace_orders_paginated(
  text, text, text, integer, text, text, text, text, text, text[], uuid, integer, integer
);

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
  p_sort_dir text default 'asc'
)
returns jsonb
language sql
stable
as $$
with params as (
  select
    upper(trim(coalesce(p_type, 'NDR'))) as type,
    trim(coalesce(p_search, '')) as search,
    upper(trim(coalesce(p_payment, 'ALL'))) as payment,
    p_transit_days as transit_days,
    upper(trim(coalesce(p_previous_ndr, 'ALL'))) as previous_ndr,
    upper(trim(coalesce(p_ndr_filter, 'ALL'))) as ndr_filter,
    upper(trim(coalesce(p_rto_journey, 'ALL'))) as rto_journey,
    upper(trim(coalesce(p_transition_tag, 'ALL'))) as transition_tag,
    upper(trim(coalesce(p_remark, ''))) as remark,
    nullif(array_remove(array(
      select upper(trim(x))
      from unnest(coalesce(p_remarks, '{}'::text[])) as x
      where nullif(trim(x), '') is not null
    ), ''), '{}'::text[]) as remarks,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 1000) as page_size,
    ((now() at time zone 'Asia/Kolkata')::date) as today_india,
    case when lower(trim(coalesce(p_sort_dir, 'asc'))) = 'desc' then 'desc' else 'asc' end as sort_dir
),
previous_ndr_orders as (
  select distinct ojl.order_id_clean
  from public.order_journey_logs ojl
  cross join params p
  where ojl.event_type = 'NDR'
    and ojl.event_date::date < p.today_india
),
done_today_orders as (
  select distinct ol.order_id_clean
  from public.order_logs ol
  cross join params p
  where ol.queue_type = p.type
    and ol.created_at >= (p.today_india::timestamp at time zone 'Asia/Kolkata')
    and ol.created_at < ((p.today_india + 1)::timestamp at time zone 'Asia/Kolkata')
),
base as (
  select
    mo.*,
    upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) as normalized_status,
    nullif(trim(coalesce(mo.delivered_date::text, '')), '') is not null as has_delivered_signal,
    upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) in (
      'READY FOR PICKUP',
      'READY TO SHIP',
      'SHIPPED',
      'IN TRANSIT',
      'OUT FOR DELIVERY',
      'OFD'
    ) as is_transit_case,
    (
      upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%'
      or upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) like '%OFD%'
    ) as is_ofd_tagged,
    (pn.order_id_clean is not null) as had_previous_ndr,
    case
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null
       and nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then
        case
          when mo.ops_updated_at is not null
           and (mo.cs_updated_at is null or mo.ops_updated_at >= mo.cs_updated_at)
            then upper(trim(mo.ops_remarks))
          else upper(trim(mo.cs_remarks))
        end
      when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null then upper(trim(mo.ops_remarks))
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null then upper(trim(mo.cs_remarks))
      else ''
    end as latest_decision,
    case
      when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null
       and (mo.ops_updated_at is null or mo.ops_updated_at < (select today_india from params)::timestamp)
        then true
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null
       and (mo.cs_updated_at is null or mo.cs_updated_at < (select today_india from params)::timestamp)
        then true
      else false
    end as is_action_taken_ndr,
    case
      when nullif(trim(coalesce(mo.ops_remarks, '')), '') is not null
       and (mo.ops_updated_at is not null or mo.cs_updated_at is not null)
        then greatest(coalesce(mo.ops_updated_at, 'epoch'::timestamp), coalesce(mo.cs_updated_at, 'epoch'::timestamp))
      when nullif(trim(coalesce(mo.cs_remarks, '')), '') is not null
        then mo.cs_updated_at
      else null
    end as latest_remark_at,
    case
      when p.type = 'SEARCH' then (
        mo.last_action_at is not null
        and mo.last_action_at::date = p.today_india
      )
      else dt.order_id_clean is not null
    end as done_today
  from public.master_orders mo
  cross join params p
  left join previous_ndr_orders pn on pn.order_id_clean = mo.order_id_clean
  left join done_today_orders dt on dt.order_id_clean = mo.order_id_clean
  where
    true
),
queue_filtered as (
  select b.*
  from base b, params p
  where
    (
      p.type = 'SEARCH'
      or (
      p.type = 'NDR'
      and b.normalized_status like '%NDR%'
      and not b.has_delivered_signal
      and nullif(trim(coalesce(b.cancelled_at::text, '')), '') is null
      )
      or (
        p.type = 'OFD'
        and b.normalized_status in ('OUT FOR DELIVERY', 'OFD')
        and not b.has_delivered_signal
        and nullif(trim(coalesce(b.cancelled_at::text, '')), '') is null
      )
      or (
        p.type = 'RTO'
        and (
          b.normalized_status like '%RTO%'
          or b.normalized_status like '%RETURNING%'
          or b.normalized_status like '%RETURNED%'
        )
      )
    )
    and not (
      b.has_delivered_signal
      and p.type in ('NDR', 'OFD')
    )
),
active_filtered as (
  select q.*
  from queue_filtered q, params p
  where
    p.type <> 'RTO'
    or (
      not (
        upper(trim(coalesce(q.payment_method, ''))) = 'COD'
        and nullif(trim(coalesce(q.cancelled_at::text, '')), '') is not null
      )
      and
      q.latest_decision not in ('NEW ORDER CREATED', 'REFUND', 'CUSTOMER DENIED', 'DO NOT REDISPATCH')
      and (
        q.latest_decision <> 'MANUALLY DISPATCHED'
        or nullif(trim(coalesce(q.rto_awb, '')), '') is null
      )
    )
),
search_filtered as (
  select a.*
  from active_filtered a, params p
  where
    p.search = ''
    or a.order_id_clean ilike ('%' || p.search || '%')
    or a.order_id ilike ('%' || p.search || '%')
    or a.customer_name ilike ('%' || p.search || '%')
    or a.phone ilike ('%' || p.search || '%')
    or a.awb ilike ('%' || p.search || '%')
),
payment_filtered as (
  select s.*
  from search_filtered s, params p
  where
    p.payment = 'ALL'
    or (p.payment = 'COD' and upper(trim(coalesce(s.payment_method, ''))) = 'COD')
    or (p.payment = 'PREPAID' and upper(trim(coalesce(s.payment_method, ''))) = 'PREPAID')
    or (
      p.payment = 'UNDEFINED'
      and upper(trim(coalesce(s.payment_method, ''))) not in ('COD', 'PREPAID')
    )
),
transit_filtered as (
  select pf.*
  from payment_filtered pf, params p
  where
    p.transit_days is null
    or (
      p.type in ('NDR', 'OFD', 'RTO')
      and pf.transit_days > p.transit_days
    )
    or (
      p.type = 'SEARCH'
      and pf.is_transit_case
      and pf.transit_days > p.transit_days
    )
),
ndr_filtered as (
  select tf.*
  from transit_filtered tf, params p
  where
    p.type <> 'NDR'
    or p.ndr_filter = 'ALL'
    or (p.ndr_filter = 'FRESH_NDR' and not tf.is_action_taken_ndr)
    or (p.ndr_filter = 'ACTION_TAKEN' and tf.is_action_taken_ndr)
    or (p.ndr_filter = 'WITHOUT_OFD' and not tf.is_ofd_tagged)
    or (p.ndr_filter = 'ONLY_OFD' and tf.is_ofd_tagged)
),
previous_ndr_filtered as (
  select nf.*
  from ndr_filtered nf, params p
  where
    p.type <> 'OFD'
    or p.previous_ndr = 'ALL'
    or (p.previous_ndr = 'PREVIOUS_NDR' and nf.had_previous_ndr)
    or (p.previous_ndr = 'FRESH_OFD' and not nf.had_previous_ndr)
),
rto_journey_filtered as (
  select pnf.*
  from previous_ndr_filtered pnf, params p
  where
    p.rto_journey = 'ALL'
    or (p.rto_journey = 'NDR_TO_RTO' and coalesce(pnf.transition_tags, '{}'::text[]) @> array['NDR_TO_RTO']::text[])
    or (p.rto_journey = 'DIRECT_RTO' and not (coalesce(pnf.transition_tags, '{}'::text[]) @> array['NDR_TO_RTO']::text[]))
),
transition_filtered as (
  select rjf.*
  from rto_journey_filtered rjf, params p
  where
    p.transition_tag = 'ALL'
    or coalesce(rjf.transition_tags, '{}'::text[]) @> array[p.transition_tag]::text[]
),
remark_filtered as (
  select tf.*
  from transition_filtered tf, params p
  where
    (p.remark = '' and p.remarks is null)
    or (
      p.remark <> ''
      and (
        upper(trim(coalesce(tf.cs_remarks, ''))) = p.remark
        or upper(trim(coalesce(tf.ops_remarks, ''))) = p.remark
        or upper(trim(coalesce(tf.cs_notes, ''))) = p.remark
        or upper(trim(coalesce(tf.ops_notes, ''))) = p.remark
      )
    )
    or (
      p.remarks is not null
      and (
        upper(trim(coalesce(tf.cs_remarks, ''))) = any (p.remarks)
        or upper(trim(coalesce(tf.ops_remarks, ''))) = any (p.remarks)
        or upper(trim(coalesce(tf.cs_notes, ''))) = any (p.remarks)
        or upper(trim(coalesce(tf.ops_notes, ''))) = any (p.remarks)
      )
    )
),
visible_filtered as (
  select rf.*
  from remark_filtered rf, params p
  where
    p.current_user_id is null
    or rf.assigned_to_user_id is null
    or rf.assigned_to_user_id = p.current_user_id
),
stats as (
  select
    count(*)::integer as team_visible_count,
    count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'COD')::integer as cod_count,
    count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'PREPAID')::integer as prepaid_count,
    count(*) filter (where done_today)::integer as completed_count
  from remark_filtered
),
total as (
  select count(*)::integer as total_count
  from visible_filtered
),
ordered as (
  select vf.*
  from visible_filtered vf, params p
  order by
    vf.done_today asc,
    case when p.sort_dir = 'asc' then vf.order_date end asc nulls last,
    case when p.sort_dir = 'desc' then vf.order_date end desc nulls last,
    vf.id asc
),
paged as (
  select o.*
  from ordered o, params p
  offset (select ((page - 1) * page_size) from params)
  limit (select page_size from params)
)
select jsonb_build_object(
  'totalCount', (select total_count from total),
  'stats', jsonb_build_object(
    'totalMatchingCount', s.team_visible_count,
    'visibleCount', s.team_visible_count,
    'teamVisibleCount', s.team_visible_count,
    'codCount', s.cod_count,
    'prepaidCount', s.prepaid_count,
    'completedCount', s.completed_count
  ),
  'data', coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'order_id_clean', p.order_id_clean,
          'order_id', p.order_id,
          'order_date', p.order_date,
          'pickup_date', p.pickup_date,
          'transit_days', p.transit_days,
          'customer_name', p.customer_name,
          'phone', p.phone,
          'payment_method', p.payment_method,
          'city', p.city,
          'state', p.state,
          'pincode', p.pincode,
          'order_total', p.order_total,
          'shopify_status', p.shopify_status,
          'cancelled_at', p.cancelled_at,
          'tracking_link', p.tracking_link,
          'courier_service', p.courier_service,
          'awb', p.awb,
          'current_status', p.current_status,
          'assigned_to_user_id', p.assigned_to_user_id,
          'assigned_to_name', p.assigned_to_name,
          'attempt_count', coalesce(p.attempt_count, 0),
          'dispatch_count', coalesce(p.dispatch_count, 0),
          'ops_agent', p.ops_agent,
          'ops_remarks', p.ops_remarks,
          'ops_notes', p.ops_notes,
          'ops_updated_at', p.ops_updated_at,
          'cs_agent', p.cs_agent,
          'cs_remarks', p.cs_remarks,
          'cs_notes', p.cs_notes,
          'cs_updated_at', p.cs_updated_at,
          'rto_redispatch_date', p.rto_redispatch_date,
          'rto_manual_dispatch_date', p.rto_manual_dispatch_date,
          'rto_courier_partner', p.rto_courier_partner,
          'rto_awb', p.rto_awb,
          'rto_updated_at', p.rto_updated_at,
          'last_action_by', p.last_action_by,
          'last_action_at', p.last_action_at,
          'done_today', p.done_today,
          'created_at', p.created_at,
          'updated_at', p.updated_at,
          'transition_tags', coalesce(p.transition_tags, '{}'::text[]),
          'had_previous_ndr', p.had_previous_ndr,
          'ndr_display_label', case
            when p.normalized_status like '%NDR%' and coalesce(p.attempt_count, 0) > 0
              then 'NDR - ' || coalesce(p.attempt_count, 0)::text
            when p.normalized_status like '%NDR%'
              then 'NDR'
            else null
          end,
          'show_ofd_tag', upper(replace(trim(coalesce(p.current_status, '')), '_', ' ')) like '%OUT FOR DELIVERY%'
            or upper(replace(trim(coalesce(p.current_status, '')), '_', ' ')) like '%OFD%',
          'is_action_taken_ndr', p.is_action_taken_ndr
        )
        order by
          p.done_today asc,
          case when (select sort_dir from params) = 'asc' then p.order_date end asc nulls last,
          case when (select sort_dir from params) = 'desc' then p.order_date end desc nulls last,
          p.id asc
      )
      from paged p
    ),
    '[]'::jsonb
  )
)
from stats s;
$$;

notify pgrst, 'reload schema';
