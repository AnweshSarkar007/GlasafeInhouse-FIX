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
--   * Automatic transitions -> the best same-day workspace action on the SAME
--       order, preferring queue_type = event_type when possible and otherwise
--       using the latest order_logs.created_at for that order/date.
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

-- 2. Automatic transitions: best same-day workspace action for that journey row.
with matched_actions as (
  select
    jl.id,
    best.agent_user_id,
    best.agent_name,
    best.agent_role
  from public.order_journey_logs jl
  left join lateral (
    select
      ol.agent_user_id,
      ol.agent_name,
      ol.agent_role
    from public.order_logs ol
    where ol.order_id_clean = jl.order_id_clean
      and (ol.created_at + interval '5 hours 30 minutes')::date = jl.event_date
    order by
      case
        when nullif(upper(trim(ol.queue_type)), '') = nullif(
          upper(trim(
            case
              when jl.event_type in ('RTO_MANUAL_DISPATCH', 'RTO_NEW_ORDER_CREATED') then 'RTO'
              else jl.event_type
            end
          )),
          ''
        ) then 0
        when ol.queue_type is null or trim(ol.queue_type) = '' then 1
        else 2
      end,
      ol.created_at desc,
      ol.id desc
    limit 1
  ) best on true
  where best.agent_user_id is not null
     or nullif(trim(best.agent_name), '') is not null
     or nullif(trim(best.agent_role), '') is not null
)
update public.order_journey_logs jl
set attributed_agent_user_id = m.agent_user_id,
    attributed_agent_name = m.agent_name,
    attributed_agent_role = m.agent_role
from matched_actions m
where jl.transition_code is not null
  and jl.id = m.id
  and jl.source_action_id is null;

notify pgrst, 'reload schema';
