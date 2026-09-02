-- Apply manually in Supabase SQL editor before deploying the matching server.js.
alter table public.employee_users
  add column if not exists team_performance_access boolean not null default false,
  add column if not exists incentive_engine_access boolean not null default false,
  add column if not exists founder_dashboard_access boolean not null default false;

update public.employee_users
set team_performance_access = true,
    incentive_engine_access = true,
    founder_dashboard_access = true
where user_role = 'ADMIN';
