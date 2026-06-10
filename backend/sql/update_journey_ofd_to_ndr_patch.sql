/*
  Forward fix for public.update_order_journey_logs().

  The body of update_order_journey_logs() lives only in the database (it is not
  in this repository), so this file documents the change to apply there and
  ships a re-runnable backfill (sql/backfill_journey_transitions.sql) that
  populates the same transition codes for existing rows.

  REQUIRED RULE TO ADD inside update_order_journey_logs(), alongside the other
  transition rules, before automatic rows are inserted/updated:

    when previous_event_type = 'OFD' and event_type = 'NDR' then
        transition_code   = 'OFD_TO_NDR'
        transition_source = 'SYSTEM'
        transition_at     = now()

  Keep every other existing transition rule unchanged:

    NDR -> DELIVERED  => NDR_TO_DELIVERED
    NDR -> RTO        => NDR_TO_RTO
    OFD -> DELIVERED  => OFD_TO_DELIVERED
    OFD -> RTO        => OFD_TO_RTO

  Preserve the existing suppression predicate (deleted_journey_events) so deleted
  events are not recreated.

  Until the live function is patched, run sql/backfill_journey_transitions.sql
  after each sync to populate transition codes (it is idempotent and only fills
  rows whose transition_code is null).

  Example shape of the CASE inside the function:

    transition_code := case
      when previous_event_type = 'NDR' and event_type = 'DELIVERED' then 'NDR_TO_DELIVERED'
      when previous_event_type = 'NDR' and event_type = 'RTO'       then 'NDR_TO_RTO'
      when previous_event_type = 'OFD' and event_type = 'DELIVERED' then 'OFD_TO_DELIVERED'
      when previous_event_type = 'OFD' and event_type = 'NDR'       then 'OFD_TO_NDR'
      when previous_event_type = 'OFD' and event_type = 'RTO'       then 'OFD_TO_RTO'
      else transition_code
    end;
*/
