-- Action-time snapshots + authenticated attribution for order_logs.
--
-- These columns make the Daily NDR Work Report historically correct: each saved
-- action keeps the queue it was worked in, and the order status / AWB as they
-- were AT THE MOMENT OF THE SAVE (so an order worked as "NDR 2" still exports
-- as "NDR 2" even after it later becomes Delivered or RTO).
--
-- The backend derives every snapshot from the authenticated session and the
-- selected master_orders row. They are never trusted from the browser.
--
-- Run order: this migration must be applied BEFORE the updated
-- save_workspace_case.sql and before get_daily_ndr_work_report.sql.

alter table public.order_logs
  add column if not exists queue_type        text,
  add column if not exists status_at_action  text,
  add column if not exists awb_at_action      text,
  add column if not exists agent_user_id      uuid,
  add column if not exists agent_role         text;

create index if not exists idx_order_logs_order_created
  on public.order_logs (order_id_clean, created_at);

create index if not exists idx_order_logs_queue_created
  on public.order_logs (queue_type, created_at);

create index if not exists idx_order_logs_agent_user
  on public.order_logs (agent_user_id);

-- Best-effort backfill of agent_user_id / agent_role from the recorded agent
-- name, only when it matches exactly one active employee. Legacy rows whose
-- names do not match an employee stay null (they report as "Unassigned / System").
update public.order_logs ol
set agent_user_id = e.id,
    agent_role    = coalesce(ol.agent_role, e.user_role)
from public.employee_users e
where ol.agent_user_id is null
  and ol.agent_name is not null
  and lower(trim(ol.agent_name)) = lower(trim(e.employee_name))
  and (
    select count(*) from public.employee_users e2
    where lower(trim(e2.employee_name)) = lower(trim(ol.agent_name))
  ) = 1;

-- Legacy queue backfill: older rows stored the workspace tab in action_section
-- (e.g. 'NDR' / 'OFD' / 'RTO'). Use that as the queue_type when it is one of the
-- known queues and queue_type has not been set yet.
update public.order_logs
set queue_type = action_section
where queue_type is null
  and action_section in ('NDR', 'OFD', 'RTO', 'SEARCH');

notify pgrst, 'reload schema';
