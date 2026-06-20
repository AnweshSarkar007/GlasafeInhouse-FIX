/-- Compute automatic journey transition codes from the event sequence.
--
-- The live update_order_journey_logs() function records flat courier events
-- (NDR / OFD / DELIVERED / RTO / IN_TRANSIT / ...) but does not always populate
-- previous_event_type / transition_code. This migration derives them per order
-- from the ordered event stream so the operations report has real transitions.
--
-- It is IDEMPOTENT and re-runnable: it only fills rows whose transition_code is
-- still null, and it never recreates events an admin has deleted (those rows are
-- gone from the table and recorded in deleted_journey_events).
--
-- Mapping (previous_event_type -> event_type => transition_code):
--   NDR -> DELIVERED  => NDR_TO_DELIVERED
--   NDR -> RTO        => NDR_TO_RTO
--   OFD -> DELIVERED  => OFD_TO_DELIVERED
--   OFD -> NDR        => OFD_TO_NDR        (explicitly requested)
--   OFD -> RTO        => OFD_TO_RTO
--
-- Manual transitions (RTO_TO_MANUAL_DISPATCH / RTO_TO_NEW_ORDER_CREATED) are
-- written directly by record_manual_rto_transition and are left untouched here.

with ordered as (
  select
    ol.id,
    ol.order_id_clean,
    ol.event_type,
    ol.event_date,
    coalesce(ol.transition_at, ol.created_at, (ol.event_date::timestamp)) as ts,
    lag(ol.event_type) over (
      partition by ol.order_id_clean
      order by coalesce(ol.transition_at, ol.created_at, (ol.event_date::timestamp)), ol.id
    ) as prev_event_type
  from public.order_journey_logs ol
  where ol.transition_code is null
),
mapped as (
  select
    o.*,
    case
      when o.prev_event_type = 'NDR' and o.event_type = 'DELIVERED' then 'NDR_TO_DELIVERED'
      when o.prev_event_type = 'NDR' and o.event_type = 'RTO'       then 'NDR_TO_RTO'
      when o.prev_event_type = 'OFD' and o.event_type = 'DELIVERED' then 'OFD_TO_DELIVERED'
      when o.prev_event_type = 'OFD' and o.event_type = 'NDR'       then 'OFD_TO_NDR'
      when o.prev_event_type = 'OFD' and o.event_type = 'RTO'       then 'OFD_TO_RTO'
      else null
    end as new_code
  from ordered o
)
update public.order_journey_logs jl
set
  previous_event_type = coalesce(jl.previous_event_type, m.prev_event_type),
  transition_code     = m.new_code,
  transition_source   = coalesce(jl.transition_source, 'SYSTEM'),
  transition_at       = coalesce(jl.transition_at, m.ts)
from mapped m
where jl.id = m.id
  and m.new_code is not null
  -- Do not resurrect a transition an admin explicitly deleted.
  and not exists (
    select 1
    from public.deleted_journey_events dje
    where dje.order_id_clean = jl.order_id_clean
      and dje.event_date = jl.event_date::date
      and dje.event_type = jl.event_type
      and coalesce(dje.transition_code, '') = coalesce(m.new_code, '')
  );

notify pgrst, 'reload schema';
