-- Authenticated agent attribution for journey transitions.
--
-- KPI reporting must attribute each transition to a real, authenticated human
-- action -- never to a name parsed from free-text remarks. These columns store
-- the attributed agent so the operations report can group by agent_user_id.
--
-- Population is done by sql/backfill_journey_attribution.sql and, going forward,
-- can be refreshed by re-running it (or wiring the same logic into the live
-- update_order_journey_logs function).

alter table public.order_journey_logs
  add column if not exists attributed_agent_user_id uuid,
  add column if not exists attributed_agent_name    text,
  add column if not exists attributed_agent_role    text;

create index if not exists idx_journey_attributed_agent
  on public.order_journey_logs (attributed_agent_user_id);

notify pgrst, 'reload schema';
