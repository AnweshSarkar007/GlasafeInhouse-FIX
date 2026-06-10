-- Populate authenticated agent attribution on journey transitions.
--
-- Run AFTER:
--   1. sql/add_order_log_report_snapshots.sql  (adds order_logs.agent_user_id / agent_role)
--   2. sql/add_journey_agent_attribution.sql   (adds the attributed_* columns)
--   3. sql/backfill_journey_transitions.sql     (populates transition_code)
--
-- Re-runnable. Resets and recomputes the attributed_* columns for every
-- transition row.
--
-- Rules:
--   * Manual transitions  -> the agent of the linked saved action
--       (source_action_id -> order_logs.action_id).
--   * Automatic transitions -> the latest human action on the SAME order whose
--       order_logs.created_at <= the transition timestamp.
--   * Otherwise null  -> displayed as "Unassigned / System".
--   Deleted actions are already removed from order_logs, so they cannot remain
--   attributed.

-- Clear existing attribution on transition rows so re-runs stay consistent.
update public.order_journey_logs
set attributed_agent_user_id = null,
    attributed_agent_name    = null,
    attributed_agent_role    = null
where transition_code is not null;

-- 1. Manual transitions: attribute to the saved action's agent.
update public.order_journey_logs jl
set attributed_agent_user_id = a.agent_user_id,
    attributed_agent_name    = a.agent_name,
    attributed_agent_role    = a.agent_role
from (
  select distinct on (action_id)
    action_id, agent_user_id, agent_name, agent_role
  from public.order_logs
  where action_id is not null
  order by action_id, created_at
) a
where jl.source_action_id is not null
  and jl.source_action_id = a.action_id;

-- 2. Automatic transitions: latest human action at/just-before the transition.
update public.order_journey_logs jl
set attributed_agent_user_id = (
      select ol.agent_user_id from public.order_logs ol
      where ol.order_id_clean = jl.order_id_clean
        and ol.created_at <= coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp)
      order by ol.created_at desc, ol.id desc limit 1
    ),
    attributed_agent_name = (
      select ol.agent_name from public.order_logs ol
      where ol.order_id_clean = jl.order_id_clean
        and ol.created_at <= coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp)
      order by ol.created_at desc, ol.id desc limit 1
    ),
    attributed_agent_role = (
      select ol.agent_role from public.order_logs ol
      where ol.order_id_clean = jl.order_id_clean
        and ol.created_at <= coalesce(jl.transition_at, jl.created_at, jl.event_date::timestamp)
      order by ol.created_at desc, ol.id desc limit 1
    )
where jl.transition_code is not null
  and jl.source_action_id is null;

notify pgrst, 'reload schema';
