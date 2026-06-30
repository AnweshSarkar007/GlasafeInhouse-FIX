-- Repair helper for shipment files that were imported in historical mode too late,
-- causing automatic journey rows to be stamped with the import day instead of the
-- real courier event date.
--
-- How to use:
-- 1. Replace the date window and actor name below.
-- 2. Run the PREVIEW query first and inspect the candidate rows.
-- 3. Run the INSERT only if the preview matches the bad import batch.
-- 4. Refresh report facts for the affected orders.

-- ===== PREVIEW suspicious auto-created rows =====
with candidate_rows as (
  select
    ojl.id,
    ojl.order_id_clean,
    ojl.event_date,
    ojl.event_type,
    ojl.event_status,
    ojl.created_at,
    ojl.transition_code,
    ojl.source_action_id
  from public.order_journey_logs ojl
  where ojl.created_at >= '2026-06-30T00:00:00+05:30'::timestamptz
    and ojl.created_at < '2026-07-01T00:00:00+05:30'::timestamptz
    and ojl.source_action_id is null
    and ojl.event_type in ('IN_TRANSIT', 'OFD', 'NDR', 'RTO', 'DELIVERED')
    and ojl.event_date = (ojl.created_at at time zone 'Asia/Kolkata')::date
)
select *
from candidate_rows
order by created_at desc, order_id_clean asc;

-- ===== SOFT DELETE the bad rows =====
-- Uncomment after verifying the preview result set.
--
-- with candidate_rows as (
--   select
--     ojl.*
--   from public.order_journey_logs ojl
--   where ojl.created_at >= '2026-06-30T00:00:00+05:30'::timestamptz
--     and ojl.created_at < '2026-07-01T00:00:00+05:30'::timestamptz
--     and ojl.source_action_id is null
--     and ojl.event_type in ('IN_TRANSIT', 'OFD', 'NDR', 'RTO', 'DELIVERED')
--     and ojl.event_date = (ojl.created_at at time zone 'Asia/Kolkata')::date
-- ),
-- inserted_deletes as (
--   insert into public.deleted_journey_events (
--     original_journey_log_id,
--     order_id_clean,
--     event_date,
--     event_type,
--     transition_code,
--     original_payload,
--     deleted_by_name,
--     delete_reason
--   )
--   select
--     c.id,
--     c.order_id_clean,
--     c.event_date,
--     c.event_type,
--     c.transition_code,
--     to_jsonb(c),
--     'Codex Repair',
--     'Historical shipment import created same-day automatic journey rows'
--   from candidate_rows c
--   on conflict (order_id_clean, event_date, event_type, transition_code)
--   do update set
--     original_journey_log_id = excluded.original_journey_log_id,
--     original_payload = excluded.original_payload,
--     deleted_by_name = excluded.deleted_by_name,
--     delete_reason = excluded.delete_reason,
--     deleted_at = now()
--   returning order_id_clean
-- )
-- select public.refresh_report_order_facts(array_agg(distinct order_id_clean))
-- from inserted_deletes;
