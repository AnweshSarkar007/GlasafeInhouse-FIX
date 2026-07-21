-- Legacy report RPC cleanup.
-- Run this manually in the Supabase SQL editor if the old non-v2 functions
-- still exist in the database.

drop function if exists public.get_team_performance_dashboard(date, date);
drop function if exists public.get_cod_team_report(date, date, uuid, text);
drop function if exists public.get_abc_team_report(date, date, uuid, text);

notify pgrst, 'reload schema';
