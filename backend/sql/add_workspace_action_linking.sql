create extension if not exists pgcrypto;

alter table public.order_logs
add column if not exists action_id uuid;

alter table public.order_journey_logs
add column if not exists source_action_id uuid;

create index if not exists idx_order_logs_action_id
on public.order_logs (action_id);

create index if not exists idx_order_journey_source_action_id
on public.order_journey_logs (source_action_id);

with grouped_actions as (
  select
    order_id_clean,
    created_at,
    action_section,
    agent_name,
    gen_random_uuid() as generated_action_id
  from public.order_logs
  where action_id is null
  group by order_id_clean, created_at, action_section, agent_name
)
update public.order_logs ol
set action_id = ga.generated_action_id
from grouped_actions ga
where ol.action_id is null
  and ol.order_id_clean is not distinct from ga.order_id_clean
  and ol.created_at is not distinct from ga.created_at
  and ol.action_section is not distinct from ga.action_section
  and ol.agent_name is not distinct from ga.agent_name;

notify pgrst, 'reload schema';
