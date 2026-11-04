drop function if exists public.get_founder_pnl_dashboard(date);
drop function if exists public.save_founder_pnl_inputs(
  date,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  numeric,
  text,
  uuid,
  text
);
drop table if exists public.founder_pnl_monthly_inputs;

create table if not exists public.founder_monthly_inputs (
  id bigserial primary key,
  period_month date not null unique,
  cost_of_product numeric(14,2) not null default 0,
  ad_spends_google numeric(14,2) not null default 0,
  ad_spends_meta numeric(14,2) not null default 0,
  shipping_charges_shiprocket numeric(14,2) not null default 0,
  shipping_charges_delhivery numeric(14,2) not null default 0,
  shipping_charges_shadowfax numeric(14,2) not null default 0,
  shiprocket_platform_fees numeric(14,2) not null default 0,
  shopify_commission numeric(14,2) not null default 0,
  shopify_platform_fees numeric(14,2) not null default 0,
  shopify_apps_fees numeric(14,2) not null default 0,
  gokwik_commission numeric(14,2) not null default 0,
  gokwik_engage_fees numeric(14,2) not null default 0,
  gokwik_engage_marketing numeric(14,2) not null default 0,
  marketing_team_expense numeric(14,2) not null default 0,
  shoot_cost numeric(14,2) not null default 0,
  abandoned_cart_closing_team numeric(14,2) not null default 0,
  agency_cost numeric(14,2) not null default 0,
  website_team_cost numeric(14,2) not null default 0,
  notes text,
  created_by_user_id uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_by_user_id uuid,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  constraint founder_monthly_inputs_period_chk
    check (period_month = date_trunc('month', period_month::timestamp)::date)
);

alter table public.founder_monthly_inputs enable row level security;

alter table if exists public.founder_monthly_inputs
  add column if not exists website_team_cost numeric(14,2) not null default 0;

alter table if exists public.founder_monthly_inputs
  add column if not exists shipping_charges_shadowfax numeric(14,2) not null default 0;

revoke all on table public.founder_monthly_inputs from public;
revoke all on table public.founder_monthly_inputs from anon;
revoke all on table public.founder_monthly_inputs from authenticated;
grant select, insert, update on table public.founder_monthly_inputs to service_role;

grant usage, select on sequence public.founder_monthly_inputs_id_seq to service_role;
