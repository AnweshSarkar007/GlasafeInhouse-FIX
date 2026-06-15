EXPLAIN (ANALYZE, BUFFERS)
with params as (
  select
    'NDR'::text as type,
    ''::text as search,
    'ALL'::text as payment,
    null::integer as transit_days,
    'ALL'::text as previous_ndr,
    'ALL'::text as ndr_filter,
    'ALL'::text as rto_journey,
    'ALL'::text as transition_tag,
    ''::text as remark,
    null::text[] as remarks,
    null::uuid as current_user_id,
    1::integer as page,
    50::integer as page_size,
    ((now() at time zone 'Asia/Kolkata')::date) as today_india,
    'asc'::text as sort_dir
),
base as (
  select
    mo.*,
    upper(replace(trim(coalesce(mo.current_status, '')), '_', ' ')) as normalized_status,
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
    exists (
      select 1
      from public.order_journey_logs ojl
      where ojl.order_id_clean = mo.order_id_clean
        and ojl.event_type = 'NDR'
        and ojl.event_date::date < (select today_india from params)
    ) as had_previous_ndr,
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
    (
      mo.last_action_at is not null
      and mo.last_action_at::date = (select today_india from params)
    ) as done_today
  from public.master_orders mo
  cross join params p
  where
    mo.assigned_to_user_id is null
    or p.current_user_id is null
    or mo.assigned_to_user_id = p.current_user_id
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
        and b.normalized_status not in ('DELIVERED', 'RETURN DELIVERED', 'RTO DELIVERED')
      )
      or (
        p.type = 'OFD'
        and b.normalized_status in ('OUT FOR DELIVERY', 'OFD')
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
      b.normalized_status in ('DELIVERED', 'RETURN DELIVERED', 'RTO DELIVERED')
      and p.type in ('NDR', 'OFD')
    )
),
active_filtered as (
  select q.*
  from queue_filtered q, params p
  where
    p.type <> 'RTO'
    or (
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
stats as (
  select
    count(*)::integer as total_count,
    count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'COD')::integer as cod_count,
    count(*) filter (where upper(trim(coalesce(payment_method, ''))) = 'PREPAID')::integer as prepaid_count,
    count(*) filter (where done_today)::integer as completed_count
  from remark_filtered
),
ordered as (
  select tf.*
  from remark_filtered tf, params p
  order by
    tf.done_today asc,
    case when p.sort_dir = 'asc' then tf.order_date end asc nulls last,
    case when p.sort_dir = 'desc' then tf.order_date end desc nulls last,
    tf.id asc
),
paged as (
  select o.*
  from ordered o, params p
  offset (select ((page - 1) * page_size) from params)
  limit (select page_size from params)
)
select jsonb_build_object(
  'totalCount', s.total_count,
  'stats', jsonb_build_object(
    'visibleCount', s.total_count,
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
