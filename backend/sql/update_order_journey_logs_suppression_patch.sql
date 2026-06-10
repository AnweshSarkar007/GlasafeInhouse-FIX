/*
  The repository does not contain the current body of public.update_order_journey_logs().
  Apply this predicate inside each INSERT/UPSERT source query in that function before
  automatic journey rows are inserted.

  Required behavior:
  Do not recreate an automatic journey event that was explicitly deleted by an admin
  and recorded in public.deleted_journey_events.

  The predicate must compare the candidate automatic row values:
    candidate_order_id_clean
    candidate_event_date
    candidate_event_type
    candidate_transition_code

  Add this NOT EXISTS clause to every automatic-event SELECT in update_order_journey_logs().
*/

/*
and not exists (
  select 1
  from public.deleted_journey_events dje
  where dje.order_id_clean = candidate_order_id_clean
    and dje.event_date = candidate_event_date::date
    and dje.event_type = candidate_event_type
    and coalesce(dje.transition_code, '') = coalesce(candidate_transition_code, '')
);
*/

/*
  Example shape:

  insert into public.order_journey_logs (...)
  select ...
  from ...
  where ...
    and not exists (
      select 1
      from public.deleted_journey_events dje
      where dje.order_id_clean = <the selected order_id_clean>
        and dje.event_date = <the selected event_date>::date
        and dje.event_type = <the selected event_type>
        and coalesce(dje.transition_code, '') = coalesce(<the selected transition_code>, '')
    );

  Do not apply this suppression to unrelated dates or future events.
*/
