create table if not exists public.kwikengage_agent_assignments (
  assignment_key text primary key,
  ticket_id text not null,
  channel text,
  agent_name text not null,
  first_assigned_at timestamptz,
  first_agent_message_time timestamptz,
  last_agent_message_time timestamptz,
  first_customer_message_time timestamptz,
  last_customer_message_time timestamptz,
  last_resolution_time timestamptz,
  frt_seconds integer,
  agent_turns integer,
  customer_turns integer,
  escalated boolean,
  resolved boolean,
  closed boolean,
  transferred boolean,
  resolution_time_seconds integer,
  ticket_created_at timestamptz,
  ticket_updated_at timestamptz,
  agent_report_source_file text,
  agent_report_imported_at timestamptz,
  row_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.kwikengage_agent_assignments
  add column if not exists channel text;

create index if not exists kwikengage_agent_assignments_ticket_idx
  on public.kwikengage_agent_assignments (ticket_id);

create index if not exists kwikengage_agent_assignments_agent_assigned_idx
  on public.kwikengage_agent_assignments (agent_name, first_assigned_at);

create index if not exists kwikengage_agent_assignments_resolution_idx
  on public.kwikengage_agent_assignments (last_resolution_time);
