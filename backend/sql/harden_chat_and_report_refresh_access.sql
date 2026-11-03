-- Keep chat and report-fact refresh access behind the trusted backend client.
-- The application uses the Supabase service-role key for both workflows.

begin;

alter table public.chat_messages enable row level security;
revoke all privileges on table public.chat_messages from public, anon, authenticated;
grant all privileges on table public.chat_messages to service_role;

alter function public.refresh_report_order_facts(text[], date, date)
  set search_path = pg_catalog, public;

revoke execute on function public.refresh_report_order_facts(text[], date, date)
  from public, anon, authenticated;
grant execute on function public.refresh_report_order_facts(text[], date, date)
  to service_role;

commit;
