create or replace view public.order_journey_rollup_view as
with event_base as (
  select
    jl.id,
    jl.order_id_clean,
    jl.event_date,
    jl.event_type,
    upper(trim(coalesce(jl.event_status, jl.event_type, ''))) as event_status_norm,
    jl.ndr_attempt_count,
    jl.previous_event_type,
    sum(case when jl.event_type = 'NDR' then 1 else 0 end) over (
      partition by jl.order_id_clean
      order by coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp), jl.id
      rows between unbounded preceding and current row
    ) as ndr_sequence_no,
    jl.transition_code,
    jl.attributed_agent_user_id,
    jl.attributed_agent_name,
    jl.attributed_agent_role,
    coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp) as event_ts
  from public.order_journey_logs jl
  where jl.order_id_clean is not null
    and not exists (
      select 1
      from public.deleted_journey_events dje
      where dje.order_id_clean = jl.order_id_clean
        and dje.event_date = jl.event_date
        and dje.event_type = jl.event_type
        and coalesce(dje.transition_code, '') = coalesce(jl.transition_code, '')
    )
),
latest_event as (
  select distinct on (order_id_clean)
    order_id_clean,
    event_type as latest_event_type,
    event_status_norm as latest_event_status,
    event_ts as latest_event_at,
    attributed_agent_user_id as latest_agent_user_id,
    attributed_agent_name as latest_agent_name,
    attributed_agent_role as latest_agent_role
  from event_base
  order by order_id_clean, event_ts desc, id desc
),
agg as (
  select
    order_id_clean,
    bool_or(event_type = 'OFD') as ofd,
    bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 1) as ndr1,
    bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 2) as ndr2,
    bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) = 3) as ndr3,
    bool_or(event_type = 'NDR' and coalesce(ndr_attempt_count, ndr_sequence_no) >= 4) as ndr4,
    bool_or(
      transition_code = 'OFD_TO_NDR'
      or (event_type = 'NDR' and previous_event_type = 'OFD')
    ) as ofd_to_ndr,
    bool_or(event_type = 'RTO') as rto,
    bool_or(event_type = 'DELIVERED' or event_status_norm in ('DELIVERED', 'FULFILLED')) as delivered,
    bool_or(event_type = 'RTO_MANUAL_DISPATCH') as rto_manual_dispatch,
    bool_or(event_type = 'RTO_NEW_ORDER_CREATED') as rto_new_order_created,
    count(*)::int as journey_event_count
  from event_base
  group by order_id_clean
)
select
  mo.order_id_clean,
  mo.order_id,
  mo.order_date,
  mo.customer_name,
  mo.phone,
  mo.payment_method,
  mo.order_total,
  mo.courier_service,
  mo.awb,
  mo.current_status,
  mo.shopify_status,
  mo.cancelled_at,
  coalesce(a.ofd, false) as ofd,
  coalesce(a.ndr1, false) as ndr1,
  coalesce(a.ndr2, false) as ndr2,
  coalesce(a.ndr3, false) as ndr3,
  coalesce(a.ndr4, false) as ndr4,
  coalesce(a.rto, false) as rto,
  coalesce(a.delivered, false) as delivered,
  coalesce(a.rto_manual_dispatch, false) as rto_manual_dispatch,
  coalesce(a.rto_new_order_created, false) as rto_new_order_created,
  coalesce(a.rto_manual_dispatch, false) or coalesce(a.rto_new_order_created, false) as rto_recovery,
  coalesce(a.delivered, false)
    or coalesce(a.rto_manual_dispatch, false)
    or coalesce(a.rto_new_order_created, false) as resolved,
  coalesce(a.journey_event_count, 0) as journey_event_count,
  le.latest_event_type,
  le.latest_event_status,
  le.latest_event_at,
  le.latest_agent_user_id,
  le.latest_agent_name,
  le.latest_agent_role,
  coalesce(a.ofd_to_ndr, false) as ofd_to_ndr
from public.master_orders mo
join agg a
  on a.order_id_clean = mo.order_id_clean
left join latest_event le
  on le.order_id_clean = mo.order_id_clean;
