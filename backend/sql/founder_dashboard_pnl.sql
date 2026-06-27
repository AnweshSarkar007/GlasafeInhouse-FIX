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

create table if not exists public.founder_pnl_monthly_inputs (
  id bigserial primary key,
  period_month date not null,
  cost_of_product numeric(14,2) not null default 0,
  ad_spends numeric(14,2) not null default 0,
  shipping_charges numeric(14,2) not null default 0,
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
  constraint founder_pnl_monthly_inputs_period_chk
    check (period_month = date_trunc('month', period_month::timestamp)::date)
);

create unique index if not exists uq_founder_pnl_monthly_inputs_period_month
  on public.founder_pnl_monthly_inputs (period_month);

create or replace function public.get_founder_pnl_dashboard(
  p_month date
)
returns jsonb
language sql
stable
security definer
as $$
with month_params as (
  select
    date_trunc('month', p_month::timestamp)::date as period_month,
    (date_trunc('month', p_month::timestamp) + interval '1 month - 1 day')::date as period_end,
    'Asia/Kolkata'::text as applied_timezone,
    now() as generated_at,
    (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata') as ts_start,
    ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata') as ts_end_exclusive
),
monthly_orders as (
  select
    f.order_id_clean,
    coalesce(f.order_total, 0)::numeric(14,2) as order_total,
    coalesce(f.current_is_delivered, false) as is_delivered,
    coalesce(f.current_is_rto, false) as is_rto,
    coalesce(f.current_is_cancelled, false) as raw_is_cancelled,
    coalesce(f.is_c2p, false) as is_c2p,
    coalesce(f.refreshed_at, now()) as refreshed_at
  from public.report_order_facts f
  cross join month_params mp
  where f.order_date >= mp.ts_start
    and f.order_date < mp.ts_end_exclusive
),
automatic_metrics as (
  select
    count(*)::int as total_orders,
    count(*) filter (where is_delivered)::int as delivered_orders,
    null::numeric(14,2) as pcs_sold,
    null::int as one_pc_sold,
    null::int as two_pc_sold,
    null::int as three_pc_sold,
    null::int as above_three_pcs_sold,
    coalesce(sum(order_total), 0)::numeric(14,2) as gross_sale,
    coalesce(sum(order_total) filter (where raw_is_cancelled and not is_rto and not is_c2p), 0)::numeric(14,2) as cancelled_value,
    coalesce(sum(order_total) filter (where is_rto), 0)::numeric(14,2) as rto_value,
    coalesce(sum(order_total) filter (where is_delivered), 0)::numeric(14,2) as net_sales,
    null::numeric(14,2) as packaging_cost,
    max(refreshed_at) as facts_last_refreshed_at
  from monthly_orders
),
manual_inputs as (
  select
    mpi.period_month,
    mpi.cost_of_product,
    mpi.ad_spends,
    mpi.shipping_charges,
    mpi.shiprocket_platform_fees,
    mpi.shopify_commission,
    mpi.shopify_platform_fees,
    mpi.shopify_apps_fees,
    mpi.gokwik_commission,
    mpi.gokwik_engage_fees,
    mpi.gokwik_engage_marketing,
    mpi.marketing_team_expense,
    mpi.shoot_cost,
    mpi.abandoned_cart_closing_team,
    mpi.agency_cost,
    mpi.website_team_cost,
    mpi.notes,
    mpi.created_by_user_id,
    mpi.created_by_name,
    mpi.created_at,
    mpi.updated_by_user_id,
    mpi.updated_by_name,
    mpi.updated_at
  from public.founder_pnl_monthly_inputs mpi
  cross join month_params mp
  where mpi.period_month = mp.period_month
),
base as (
  select
    mp.period_month,
    mp.period_end,
    mp.applied_timezone,
    mp.generated_at,
    am.total_orders,
    am.delivered_orders,
    am.pcs_sold,
    am.one_pc_sold,
    am.two_pc_sold,
    am.three_pc_sold,
    am.above_three_pcs_sold,
    am.gross_sale,
    am.cancelled_value,
    am.rto_value,
    am.net_sales,
    am.packaging_cost,
    am.facts_last_refreshed_at,
    coalesce(mi.cost_of_product, 0)::numeric(14,2) as cost_of_product,
    coalesce(mi.ad_spends, 0)::numeric(14,2) as ad_spends,
    coalesce(mi.shipping_charges, 0)::numeric(14,2) as shipping_charges,
    coalesce(mi.shiprocket_platform_fees, 0)::numeric(14,2) as shiprocket_platform_fees,
    coalesce(mi.shopify_commission, 0)::numeric(14,2) as shopify_commission,
    coalesce(mi.shopify_platform_fees, 0)::numeric(14,2) as shopify_platform_fees,
    coalesce(mi.shopify_apps_fees, 0)::numeric(14,2) as shopify_apps_fees,
    coalesce(mi.gokwik_commission, 0)::numeric(14,2) as gokwik_commission,
    coalesce(mi.gokwik_engage_fees, 0)::numeric(14,2) as gokwik_engage_fees,
    coalesce(mi.gokwik_engage_marketing, 0)::numeric(14,2) as gokwik_engage_marketing,
    coalesce(mi.marketing_team_expense, 0)::numeric(14,2) as marketing_team_expense,
    coalesce(mi.shoot_cost, 0)::numeric(14,2) as shoot_cost,
    coalesce(mi.abandoned_cart_closing_team, 0)::numeric(14,2) as abandoned_cart_closing_team,
    coalesce(mi.agency_cost, 0)::numeric(14,2) as agency_cost,
    coalesce(mi.website_team_cost, 0)::numeric(14,2) as website_team_cost,
    mi.notes,
    mi.created_by_user_id,
    mi.created_by_name,
    mi.created_at,
    mi.updated_by_user_id,
    mi.updated_by_name,
    mi.updated_at
  from month_params mp
  cross join automatic_metrics am
  left join manual_inputs mi
    on mi.period_month = mp.period_month
),
derived as (
  select
    b.*,
    round(b.gross_sale / nullif(b.total_orders, 0), 2) as aov,
    round(b.net_sales / 1.18, 2) as net_sales_without_gst,
    (
      b.shipping_charges
      + b.shiprocket_platform_fees
      + b.shopify_commission
      + b.shopify_platform_fees
      + b.shopify_apps_fees
      + b.gokwik_commission
      + b.gokwik_engage_fees
      + b.gokwik_engage_marketing
    )::numeric(14,2) as platform_level,
    (
      b.marketing_team_expense
      + b.shoot_cost
      + b.abandoned_cart_closing_team
      + b.agency_cost
      + b.website_team_cost
    )::numeric(14,2) as total_indirect_expense
  from base b
),
final_calc as (
  select
    d.*,
    round(
      d.net_sales_without_gst
      - d.cost_of_product
      - d.ad_spends
      - d.platform_level
      - d.total_indirect_expense
      - coalesce(d.packaging_cost, 0),
      2
    ) as final_performance,
    round(
      d.net_sales / nullif(d.ad_spends, 0),
      2
    ) as roas,
    case
      when (
        d.net_sales_without_gst
        - d.cost_of_product
        - d.ad_spends
        - d.platform_level
        - d.total_indirect_expense
        - coalesce(d.packaging_cost, 0)
      ) < 0
      then round(
        abs(
          d.net_sales_without_gst
          - d.cost_of_product
          - d.ad_spends
          - d.platform_level
          - d.total_indirect_expense
          - coalesce(d.packaging_cost, 0)
        ) * 100 / nullif(d.net_sales_without_gst, 0),
        2
      )
      else 0::numeric
    end as bleed_on_sales_percent
  from derived d
)
select jsonb_build_object(
  'period', jsonb_build_object(
    'monthKey', to_char(fc.period_month, 'YYYY-MM'),
    'monthStart', fc.period_month,
    'monthEnd', fc.period_end,
    'appliedTimezone', fc.applied_timezone,
    'lastRefreshedAt', coalesce(fc.facts_last_refreshed_at, fc.generated_at),
    'inputsUpdatedAt', fc.updated_at,
    'inputsUpdatedByName', fc.updated_by_name
  ),
  'automatic', jsonb_build_object(
    'totalOrders', fc.total_orders,
    'deliveredOrders', fc.delivered_orders,
    'pcsSold', fc.pcs_sold,
    'onePcSold', fc.one_pc_sold,
    'twoPcSold', fc.two_pc_sold,
    'threePcsSold', fc.three_pc_sold,
    'aboveThreePcsSold', fc.above_three_pcs_sold,
    'aov', fc.aov,
    'grossSale', fc.gross_sale,
    'cancelled', fc.cancelled_value,
    'rto', fc.rto_value,
    'netSales', fc.net_sales,
    'netSalesWithoutGst', fc.net_sales_without_gst,
    'packagingCost', fc.packaging_cost
  ),
  'manualInputs', jsonb_build_object(
    'costOfProduct', fc.cost_of_product,
    'adSpends', fc.ad_spends,
    'shippingCharges', fc.shipping_charges,
    'shiprocketPlatformFees', fc.shiprocket_platform_fees,
    'shopifyCommission', fc.shopify_commission,
    'shopifyPlatformFees', fc.shopify_platform_fees,
    'shopifyAppsFees', fc.shopify_apps_fees,
    'gokwikCommission', fc.gokwik_commission,
    'gokwikEngageFees', fc.gokwik_engage_fees,
    'gokwikEngageMarketing', fc.gokwik_engage_marketing,
    'marketingTeamExpense', fc.marketing_team_expense,
    'shootCost', fc.shoot_cost,
    'abandonedCartClosingTeam', fc.abandoned_cart_closing_team,
    'agencyCost', fc.agency_cost,
    'websiteTeamCost', fc.website_team_cost,
    'notes', fc.notes
  ),
  'derived', jsonb_build_object(
    'platformLevel', fc.platform_level,
    'totalIndirectExpense', fc.total_indirect_expense,
    'bleedOnSalesPercent', fc.bleed_on_sales_percent,
    'finalPerformance', fc.final_performance,
    'roas', fc.roas,
    'isPreliminary', true
  ),
  'pending', jsonb_build_object(
    'pcsSold', true,
    'pcsBreakup', true,
    'packagingCost', true
  )
)
from final_calc fc;
$$;

create or replace function public.save_founder_pnl_inputs(
  p_period_month date,
  p_cost_of_product numeric,
  p_ad_spends numeric,
  p_shipping_charges numeric,
  p_shiprocket_platform_fees numeric,
  p_shopify_commission numeric,
  p_shopify_platform_fees numeric,
  p_shopify_apps_fees numeric,
  p_gokwik_commission numeric,
  p_gokwik_engage_fees numeric,
  p_gokwik_engage_marketing numeric,
  p_marketing_team_expense numeric,
  p_shoot_cost numeric,
  p_abandoned_cart_closing_team numeric,
  p_agency_cost numeric,
  p_website_team_cost numeric,
  p_notes text default null,
  p_updated_by_user_id uuid default null,
  p_updated_by_name text default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_period_month date := date_trunc('month', p_period_month::timestamp)::date;
  v_now timestamptz := now();
begin
  if p_period_month is null then
    raise exception 'period_month is required';
  end if;

  insert into public.founder_pnl_monthly_inputs (
    period_month,
    cost_of_product,
    ad_spends,
    shipping_charges,
    shiprocket_platform_fees,
    shopify_commission,
    shopify_platform_fees,
    shopify_apps_fees,
    gokwik_commission,
    gokwik_engage_fees,
    gokwik_engage_marketing,
    marketing_team_expense,
    shoot_cost,
    abandoned_cart_closing_team,
    agency_cost,
    website_team_cost,
    notes,
    created_by_user_id,
    created_by_name,
    created_at,
    updated_by_user_id,
    updated_by_name,
    updated_at
  )
  values (
    v_period_month,
    coalesce(p_cost_of_product, 0),
    coalesce(p_ad_spends, 0),
    coalesce(p_shipping_charges, 0),
    coalesce(p_shiprocket_platform_fees, 0),
    coalesce(p_shopify_commission, 0),
    coalesce(p_shopify_platform_fees, 0),
    coalesce(p_shopify_apps_fees, 0),
    coalesce(p_gokwik_commission, 0),
    coalesce(p_gokwik_engage_fees, 0),
    coalesce(p_gokwik_engage_marketing, 0),
    coalesce(p_marketing_team_expense, 0),
    coalesce(p_shoot_cost, 0),
    coalesce(p_abandoned_cart_closing_team, 0),
    coalesce(p_agency_cost, 0),
    coalesce(p_website_team_cost, 0),
    nullif(trim(coalesce(p_notes, '')), ''),
    p_updated_by_user_id,
    p_updated_by_name,
    v_now,
    p_updated_by_user_id,
    p_updated_by_name,
    v_now
  )
  on conflict (period_month) do update
  set
    cost_of_product = excluded.cost_of_product,
    ad_spends = excluded.ad_spends,
    shipping_charges = excluded.shipping_charges,
    shiprocket_platform_fees = excluded.shiprocket_platform_fees,
    shopify_commission = excluded.shopify_commission,
    shopify_platform_fees = excluded.shopify_platform_fees,
    shopify_apps_fees = excluded.shopify_apps_fees,
    gokwik_commission = excluded.gokwik_commission,
    gokwik_engage_fees = excluded.gokwik_engage_fees,
    gokwik_engage_marketing = excluded.gokwik_engage_marketing,
    marketing_team_expense = excluded.marketing_team_expense,
    shoot_cost = excluded.shoot_cost,
    abandoned_cart_closing_team = excluded.abandoned_cart_closing_team,
    agency_cost = excluded.agency_cost,
    website_team_cost = excluded.website_team_cost,
    notes = excluded.notes,
    updated_by_user_id = excluded.updated_by_user_id,
    updated_by_name = excluded.updated_by_name,
    updated_at = excluded.updated_at;

  return jsonb_build_object(
    'periodMonth', v_period_month,
    'updatedAt', v_now,
    'updatedByUserId', p_updated_by_user_id,
    'updatedByName', p_updated_by_name
  );
end;
$$;

alter table public.founder_pnl_monthly_inputs enable row level security;

revoke all on table public.founder_pnl_monthly_inputs from public;
revoke all on table public.founder_pnl_monthly_inputs from anon;
revoke all on table public.founder_pnl_monthly_inputs from authenticated;
grant select, insert, update on table public.founder_pnl_monthly_inputs to service_role;

grant usage, select on sequence public.founder_pnl_monthly_inputs_id_seq to service_role;

revoke all on function public.get_founder_pnl_dashboard(date) from public;
revoke all on function public.get_founder_pnl_dashboard(date) from anon;
revoke all on function public.get_founder_pnl_dashboard(date) from authenticated;
grant execute on function public.get_founder_pnl_dashboard(date) to service_role;

revoke all on function public.save_founder_pnl_inputs(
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
) from public;
revoke all on function public.save_founder_pnl_inputs(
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
) from anon;
revoke all on function public.save_founder_pnl_inputs(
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
) from authenticated;
grant execute on function public.save_founder_pnl_inputs(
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
) to service_role;
