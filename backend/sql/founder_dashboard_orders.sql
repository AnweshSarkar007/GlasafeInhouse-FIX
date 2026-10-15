drop function if exists public.get_founder_orders_dashboard(date, date);
drop function if exists public.save_founder_orders_targets(date, numeric, numeric, numeric, text, uuid, text);

create table if not exists public.founder_dashboard_targets (
  id bigserial primary key,
  dashboard_name text not null default 'ORDERS',
  kpi_key text not null,
  target_value numeric(8,2) not null,
  target_direction text not null,
  effective_from date not null,
  effective_until date,
  notes text,
  created_by_user_id uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint founder_dashboard_targets_direction_chk
    check (target_direction in ('HIGHER_IS_BETTER', 'LOWER_IS_BETTER')),
  constraint founder_dashboard_targets_value_chk
    check (target_value >= 0 and target_value <= 100),
  constraint founder_dashboard_targets_key_chk
    check (nullif(trim(kpi_key), '') is not null),
  constraint founder_dashboard_targets_period_chk
    check (effective_until is null or effective_until >= effective_from)
);

create unique index if not exists uq_founder_dashboard_targets_dashboard_kpi_from
  on public.founder_dashboard_targets (dashboard_name, kpi_key, effective_from);

create index if not exists idx_founder_dashboard_targets_lookup
  on public.founder_dashboard_targets (dashboard_name, kpi_key, effective_from desc, created_at desc);

create or replace function public.get_founder_orders_dashboard(
  p_start_date date,
  p_end_date date
)
returns jsonb
language sql
stable
security definer
as $$
with params as (
  select
    p_start_date as start_date,
    p_end_date as end_date,
    'Asia/Kolkata'::text as applied_timezone,
    now() as last_refreshed_at
),
base_orders as (
  select
    f.order_id_clean,
    f.order_id,
    f.order_date_ist,
    upper(trim(coalesce(f.payment_group, ''))) as payment_group_norm,
    f.cod_confirmed_at,
    coalesce(f.current_is_cancelled, false) as raw_is_cancelled,
    coalesce(f.current_is_rto, false) as is_rto,
    coalesce(f.current_is_delivered, false) as is_delivered,
    coalesce(f.is_c2p, false) as is_c2p,
    coalesce(f.cod_cancel_reason_offer_not_applied, false) as cancel_offer_not_applied,
    coalesce(f.cod_cancel_reason_customer_cancelled, false) as cancel_customer_cancelled,
    coalesce(f.cod_cancel_reason_pincode_nonfunctional, false) as cancel_pincode_nonfunctional,
    f.cancellation_tag,
    coalesce(f.refreshed_at, now()) as refreshed_at
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist between p.start_date and p.end_date
),
classified as (
  select
    bo.*,
    case
      when bo.payment_group_norm in ('PARTIALLY PAID', 'PARTIALLY_PAID') then 'PARTIALLY_PAID'
      when bo.is_c2p or bo.payment_group_norm = 'COD' then 'COD'
      when bo.payment_group_norm = 'PREPAID' then 'PREPAID'
      else 'UNDEFINED'
    end as payment_cohort
  from base_orders bo
),
cohorts as (
  select
    c.*,
    (c.raw_is_cancelled and not c.is_rto) as actual_is_cancelled,
    case
      when c.raw_is_cancelled and not c.is_rto and c.cancellation_tag is not null then c.cancellation_tag
      when c.raw_is_cancelled and not c.is_rto and c.cancel_pincode_nonfunctional then 'Pincode_Nonfunctional'
      when c.raw_is_cancelled and not c.is_rto and c.cancel_offer_not_applied then 'Offer_Not_Applied'
      when c.raw_is_cancelled and not c.is_rto and c.cancel_customer_cancelled then 'Customer_Cancelled'
      when c.raw_is_cancelled and not c.is_rto then 'Customer_Cancelled'
    end as cancelled_bucket,
    case
      when c.raw_is_cancelled and not c.is_rto then 'CANCELLED'
      when c.is_rto then 'RTO'
      when c.is_delivered then 'DELIVERED'
      else 'DELIVERED'
    end as final_status
  from classified c
),
metrics as (
  select
    count(*)::int as total_orders,

    count(*) filter (where payment_cohort = 'COD')::int as cod_orders,
    count(*) filter (where payment_cohort = 'PREPAID')::int as prepaid_orders,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID')::int as partially_paid_orders,
    count(*) filter (where payment_cohort = 'UNDEFINED')::int as undefined_payment_orders,

    count(*) filter (where raw_is_cancelled)::int as overall_raw_cancelled,
    count(*) filter (where raw_is_cancelled and is_rto)::int as overall_cancelled_excluded_rto,
    0::int as overall_cancelled_excluded_c2p,
    0::int as overall_cancelled_excluded_both,
    count(*) filter (where raw_is_cancelled and is_rto)::int as overall_cancelled_excluded_total,
    count(*) filter (where actual_is_cancelled)::int as overall_cancelled,
    count(*) filter (where cancelled_bucket = 'Pincode_Nonfunctional')::int as cancelled_breakdown_pincode_nonfunctional,
    count(*) filter (where cancelled_bucket = 'Offer_Not_Applied')::int as cancelled_breakdown_offer_not_applied,
    count(*) filter (where cancelled_bucket = 'Customer_Cancelled')::int as cancelled_breakdown_customer_cancelled,
    count(*) filter (where cancelled_bucket = 'COD_CANCELLED')::int as cancelled_breakdown_cod_cancelled,
    count(*) filter (where cancelled_bucket = 'CX_NC')::int as cancelled_breakdown_cx_nc,
    count(*) filter (where cancelled_bucket = 'Prod/color_changeby_cx')::int as cancelled_breakdown_product_color_change,
    count(*) filter (where cancelled_bucket = 'C2P_Cancelled')::int as cancelled_breakdown_c2p_cancelled,
    count(*) filter (where final_status = 'DELIVERED')::int as overall_delivered,
    count(*) filter (where final_status = 'RTO')::int as overall_rto,
    count(*) filter (where final_status = 'OPEN')::int as open_orders,

    count(*) filter (where payment_cohort = 'PREPAID' and actual_is_cancelled)::int as prepaid_cancelled,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'Pincode_Nonfunctional')::int as prepaid_cancelled_breakdown_pincode_nonfunctional,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'Offer_Not_Applied')::int as prepaid_cancelled_breakdown_offer_not_applied,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'Customer_Cancelled')::int as prepaid_cancelled_breakdown_customer_cancelled,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'COD_CANCELLED')::int as prepaid_cancelled_breakdown_cod_cancelled,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'CX_NC')::int as prepaid_cancelled_breakdown_cx_nc,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'Prod/color_changeby_cx')::int as prepaid_cancelled_breakdown_product_color_change,
    count(*) filter (where payment_cohort = 'PREPAID' and cancelled_bucket = 'C2P_Cancelled')::int as prepaid_cancelled_breakdown_c2p_cancelled,
    count(*) filter (where payment_cohort = 'PREPAID' and final_status = 'DELIVERED')::int as prepaid_delivered,
    count(*) filter (where payment_cohort = 'PREPAID' and final_status = 'RTO')::int as prepaid_rto,
    count(*) filter (where payment_cohort = 'PREPAID' and final_status = 'OPEN')::int as prepaid_open_orders,

    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and actual_is_cancelled)::int as partially_paid_cancelled,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'Pincode_Nonfunctional')::int as partially_paid_cancelled_breakdown_pincode_nonfunctional,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'Offer_Not_Applied')::int as partially_paid_cancelled_breakdown_offer_not_applied,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'Customer_Cancelled')::int as partially_paid_cancelled_breakdown_customer_cancelled,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'COD_CANCELLED')::int as partially_paid_cancelled_breakdown_cod_cancelled,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'CX_NC')::int as partially_paid_cancelled_breakdown_cx_nc,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'Prod/color_changeby_cx')::int as partially_paid_cancelled_breakdown_product_color_change,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'C2P_Cancelled')::int as partially_paid_cancelled_breakdown_c2p_cancelled,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and final_status = 'DELIVERED')::int as partially_paid_delivered,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and final_status = 'RTO')::int as partially_paid_rto,
    count(*) filter (where payment_cohort = 'PARTIALLY_PAID' and final_status = 'OPEN')::int as partially_paid_open_orders,

    count(*) filter (where payment_cohort = 'COD')::int as cod_confirmed,
    count(*) filter (where payment_cohort = 'COD' and is_c2p)::int as cod_c2p_converted,
    count(*) filter (where payment_cohort = 'COD' and actual_is_cancelled)::int as cod_cancelled,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'Pincode_Nonfunctional')::int as cod_cancelled_breakdown_pincode_nonfunctional,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'Offer_Not_Applied')::int as cod_cancelled_breakdown_offer_not_applied,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'Customer_Cancelled')::int as cod_cancelled_breakdown_customer_cancelled,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'COD_CANCELLED')::int as cod_cancelled_breakdown_cod_cancelled,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'CX_NC')::int as cod_cancelled_breakdown_cx_nc,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'Prod/color_changeby_cx')::int as cod_cancelled_breakdown_product_color_change,
    count(*) filter (where payment_cohort = 'COD' and cancelled_bucket = 'C2P_Cancelled')::int as cod_cancelled_breakdown_c2p_cancelled,
    count(*) filter (where payment_cohort = 'COD' and final_status = 'DELIVERED')::int as cod_delivered,
    count(*) filter (where payment_cohort = 'COD' and final_status = 'RTO')::int as cod_rto,
    count(*) filter (where payment_cohort = 'COD' and final_status = 'OPEN')::int as cod_open_orders,

    max(refreshed_at) as facts_last_refreshed_at
  from cohorts
),
final_metrics as (
  select
    m.*,
    (m.total_orders - m.overall_cancelled)::int as net_orders,
    (m.prepaid_orders - m.prepaid_cancelled)::int as prepaid_net_orders,
    (m.partially_paid_orders - m.partially_paid_cancelled)::int as partially_paid_net_orders,
    (m.cod_orders - m.cod_cancelled)::int as cod_net_orders,

    round(m.prepaid_orders::numeric * 100 / nullif(m.total_orders, 0), 2) as prepaid_order_percent,
    round(m.partially_paid_orders::numeric * 100 / nullif(m.total_orders, 0), 2) as partially_paid_order_percent,
    round(m.cod_orders::numeric * 100 / nullif(m.total_orders, 0), 2) as cod_order_percent,

    round(m.prepaid_cancelled::numeric * 100 / nullif(m.prepaid_orders, 0), 2) as prepaid_cancelled_percent,
    round(m.prepaid_delivered::numeric * 100 / nullif(m.prepaid_orders - m.prepaid_cancelled, 0), 2) as prepaid_delivered_percent,
    round(m.prepaid_rto::numeric * 100 / nullif(m.prepaid_orders - m.prepaid_cancelled, 0), 2) as prepaid_rto_percent,

    round(m.partially_paid_cancelled::numeric * 100 / nullif(m.partially_paid_orders, 0), 2) as partially_paid_cancelled_percent,
    round(m.partially_paid_delivered::numeric * 100 / nullif(m.partially_paid_orders - m.partially_paid_cancelled, 0), 2) as partially_paid_delivered_percent,
    round(m.partially_paid_rto::numeric * 100 / nullif(m.partially_paid_orders - m.partially_paid_cancelled, 0), 2) as partially_paid_rto_percent,

    round(m.cod_confirmed::numeric * 100 / nullif(m.cod_orders, 0), 2) as cod_confirmed_percent,
    round(m.cod_c2p_converted::numeric * 100 / nullif(m.cod_orders, 0), 2) as cod_c2p_conversion_percent,
    round(m.cod_cancelled::numeric * 100 / nullif(m.cod_orders, 0), 2) as cod_cancelled_percent,
    round(m.cod_delivered::numeric * 100 / nullif(m.cod_orders - m.cod_cancelled, 0), 2) as cod_delivered_percent,
    round(m.cod_rto::numeric * 100 / nullif(m.cod_orders - m.cod_cancelled, 0), 2) as cod_rto_percent,

    round(m.overall_delivered::numeric * 100 / nullif(m.total_orders, 0), 2) as overall_delivered_percent,
    round(m.overall_cancelled::numeric * 100 / nullif(m.total_orders, 0), 2) as overall_cancelled_percent,
    round(m.overall_rto::numeric * 100 / nullif(m.total_orders, 0), 2) as overall_rto_percent
  from metrics m
),
daily_metrics as (
  select
    d.day,
    coalesce(count(*) filter (where c.order_date_ist = d.day), 0)::int as total_orders,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PREPAID'), 0)::int as prepaid_orders,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD'), 0)::int as cod_orders,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PARTIALLY_PAID'), 0)::int as partially_paid_orders,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD' and c.is_c2p), 0)::int as cod_c2p_converted,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD'), 0)::int as cod_confirmed,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD' and c.actual_is_cancelled), 0)::int as cod_cancelled,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD' and c.final_status = 'DELIVERED'), 0)::int as cod_delivered,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'COD' and c.final_status = 'RTO'), 0)::int as cod_rto,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PREPAID' and c.actual_is_cancelled), 0)::int as prepaid_cancelled,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PREPAID' and c.final_status = 'DELIVERED'), 0)::int as prepaid_delivered,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PREPAID' and c.final_status = 'RTO'), 0)::int as prepaid_rto,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PARTIALLY_PAID' and c.actual_is_cancelled), 0)::int as partially_paid_cancelled,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PARTIALLY_PAID' and c.final_status = 'DELIVERED'), 0)::int as partially_paid_delivered,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.payment_cohort = 'PARTIALLY_PAID' and c.final_status = 'RTO'), 0)::int as partially_paid_rto,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.actual_is_cancelled), 0)::int as overall_cancelled,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.final_status = 'DELIVERED'), 0)::int as overall_delivered,
    coalesce(count(*) filter (where c.order_date_ist = d.day and c.final_status = 'RTO'), 0)::int as overall_rto
  from (
    select gs::date as day
    from params p
    cross join generate_series(p.start_date, p.end_date, interval '1 day') gs
  ) d
  left join cohorts c
    on c.order_date_ist = d.day
  group by d.day
),
daily_json as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'date', to_char(dm.day, 'YYYY-MM-DD'),
        'totalOrders', dm.total_orders,
        'prepaidOrders', dm.prepaid_orders,
        'codOrders', dm.cod_orders,
        'partiallyPaidOrders', dm.partially_paid_orders,
        'codC2pConverted', dm.cod_c2p_converted,
        'codConfirmed', dm.cod_confirmed,
        'codDelivered', dm.cod_delivered,
        'codCancelled', dm.cod_cancelled,
        'codRto', dm.cod_rto,
        'prepaidDelivered', dm.prepaid_delivered,
        'prepaidCancelled', dm.prepaid_cancelled,
        'prepaidRto', dm.prepaid_rto,
        'partiallyPaidDelivered', dm.partially_paid_delivered,
        'partiallyPaidCancelled', dm.partially_paid_cancelled,
        'partiallyPaidRto', dm.partially_paid_rto,
        'overallDelivered', dm.overall_delivered,
        'overallCancelled', dm.overall_cancelled,
        'overallRto', dm.overall_rto
      )
      order by dm.day
    ),
    '[]'::jsonb
  ) as value
  from daily_metrics dm
),
target_metrics as (
  select
    'overall_delivered_percent'::text as kpi_key,
    'HIGHER_IS_BETTER'::text as target_direction,
    fm.overall_delivered_percent as actual_value
  from final_metrics fm
  union all
  select
    'overall_cancelled_percent'::text,
    'LOWER_IS_BETTER'::text,
    fm.overall_cancelled_percent
  from final_metrics fm
  union all
  select
    'overall_rto_percent'::text,
    'LOWER_IS_BETTER'::text,
    fm.overall_rto_percent
  from final_metrics fm
),
active_targets as (
  select distinct on (t.kpi_key)
    t.kpi_key,
    t.target_value,
    t.target_direction,
    t.effective_from,
    t.effective_until,
    t.notes,
    t.created_by_user_id,
    t.created_by_name,
    t.created_at,
    t.updated_at
  from public.founder_dashboard_targets t
  cross join params p
  where t.dashboard_name = 'ORDERS'
    and t.effective_from <= p.end_date
    and (t.effective_until is null or t.effective_until >= p.end_date)
  order by t.kpi_key, t.effective_from desc, t.created_at desc, t.id desc
),
target_compare as (
  select
    tm.kpi_key,
    tm.actual_value,
    coalesce(at.target_value, null) as target_value,
    coalesce(at.target_direction, tm.target_direction) as target_direction,
    at.effective_from,
    at.effective_until,
    at.notes,
    at.created_by_user_id,
    at.created_by_name,
    at.created_at,
    at.updated_at,
    case
      when at.target_value is null or tm.actual_value is null then null
      else round(tm.actual_value - at.target_value, 2)
    end as gap_percentage_points,
    case
      when at.target_value is null then 'NOT_SET'
      when tm.actual_value is null then 'NO_DATA'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
        and tm.actual_value >= at.target_value
      then 'TARGET_ACHIEVED'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
        and tm.actual_value >= at.target_value - 2
      then 'SLIGHTLY_BEHIND'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
      then 'NEEDS_ATTENTION'
      when tm.actual_value <= at.target_value
      then 'WITHIN_TARGET'
      when tm.actual_value <= at.target_value + 2
      then 'SLIGHTLY_ABOVE_LIMIT'
      else 'NEEDS_ATTENTION'
    end as status,
    case
      when at.target_value is null then 'Target Not Set'
      when tm.actual_value is null then 'No Data'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
        and tm.actual_value >= at.target_value
      then 'Target Achieved'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
        and tm.actual_value >= at.target_value - 2
      then 'Slightly Behind'
      when coalesce(at.target_direction, tm.target_direction) = 'HIGHER_IS_BETTER'
      then 'Needs Attention'
      when tm.actual_value <= at.target_value
      then 'Within Target'
      when tm.actual_value <= at.target_value + 2
      then 'Slightly Above Limit'
      else 'Needs Attention'
    end as status_label
  from target_metrics tm
  left join active_targets at
    on at.kpi_key = tm.kpi_key
),
targets_json as (
  select coalesce(
    jsonb_object_agg(
      tc.kpi_key,
      jsonb_build_object(
        'kpiKey', tc.kpi_key,
        'actualValue', tc.actual_value,
        'targetValue', tc.target_value,
        'targetDirection', tc.target_direction,
        'gapPercentagePoints', tc.gap_percentage_points,
        'status', tc.status,
        'statusLabel', tc.status_label,
        'effectiveFrom', tc.effective_from,
        'effectiveUntil', tc.effective_until,
        'notes', tc.notes,
        'createdByUserId', tc.created_by_user_id,
        'createdByName', tc.created_by_name,
        'createdAt', tc.created_at,
        'updatedAt', tc.updated_at
      )
    ),
    '{}'::jsonb
  ) as value
  from target_compare tc
)
select jsonb_build_object(
  'dateRange', jsonb_build_object(
    'startDate', p.start_date,
    'endDate', p.end_date,
    'appliedTimezone', p.applied_timezone,
    'lastRefreshedAt', coalesce(fm.facts_last_refreshed_at, p.last_refreshed_at)
  ),
  'orderVolume', jsonb_build_object(
    'totalOrders', fm.total_orders,
    'netOrders', fm.net_orders,
    'openOrders', fm.open_orders,
    'undefinedPaymentOrders', fm.undefined_payment_orders
  ),
  'prepaid', jsonb_build_object(
    'orders', fm.prepaid_orders,
    'orderPercent', fm.prepaid_order_percent,
    'cancelled', fm.prepaid_cancelled,
    'cancelledPercent', fm.prepaid_cancelled_percent,
    'cancelledBreakdown', jsonb_build_object(
      'pincodeNonfunctional', fm.prepaid_cancelled_breakdown_pincode_nonfunctional,
      'offerNotApplied', fm.prepaid_cancelled_breakdown_offer_not_applied,
      'customerCancelled', fm.prepaid_cancelled_breakdown_customer_cancelled,
      'codCancelled', fm.prepaid_cancelled_breakdown_cod_cancelled,
      'cxNc', fm.prepaid_cancelled_breakdown_cx_nc,
      'productColorChange', fm.prepaid_cancelled_breakdown_product_color_change,
      'c2pCancelled', fm.prepaid_cancelled_breakdown_c2p_cancelled
    ),
    'netOrders', fm.prepaid_net_orders,
    'delivered', fm.prepaid_delivered,
    'deliveredPercent', fm.prepaid_delivered_percent,
    'rto', fm.prepaid_rto,
    'rtoPercent', fm.prepaid_rto_percent,
    'openOrders', fm.prepaid_open_orders
  ),
  'cod', jsonb_build_object(
    'orders', fm.cod_orders,
    'orderPercent', fm.cod_order_percent,
    'confirmed', fm.cod_confirmed,
    'confirmedPercent', fm.cod_confirmed_percent,
    'c2pConverted', fm.cod_c2p_converted,
    'c2pConversionPercent', fm.cod_c2p_conversion_percent,
    'cancelled', fm.cod_cancelled,
    'cancelledPercent', fm.cod_cancelled_percent,
    'cancelledBreakdown', jsonb_build_object(
      'pincodeNonfunctional', fm.cod_cancelled_breakdown_pincode_nonfunctional,
      'offerNotApplied', fm.cod_cancelled_breakdown_offer_not_applied,
      'customerCancelled', fm.cod_cancelled_breakdown_customer_cancelled,
      'codCancelled', fm.cod_cancelled_breakdown_cod_cancelled,
      'cxNc', fm.cod_cancelled_breakdown_cx_nc,
      'productColorChange', fm.cod_cancelled_breakdown_product_color_change,
      'c2pCancelled', fm.cod_cancelled_breakdown_c2p_cancelled
    ),
    'netOrders', fm.cod_net_orders,
    'delivered', fm.cod_delivered,
    'deliveredPercent', fm.cod_delivered_percent,
    'rto', fm.cod_rto,
    'rtoPercent', fm.cod_rto_percent,
    'openOrders', fm.cod_open_orders
  ),
  'partiallyPaid', jsonb_build_object(
    'orders', fm.partially_paid_orders,
    'orderPercent', fm.partially_paid_order_percent,
    'cancelled', fm.partially_paid_cancelled,
    'cancelledPercent', fm.partially_paid_cancelled_percent,
    'cancelledBreakdown', jsonb_build_object(
      'pincodeNonfunctional', fm.partially_paid_cancelled_breakdown_pincode_nonfunctional,
      'offerNotApplied', fm.partially_paid_cancelled_breakdown_offer_not_applied,
      'customerCancelled', fm.partially_paid_cancelled_breakdown_customer_cancelled,
      'codCancelled', fm.partially_paid_cancelled_breakdown_cod_cancelled,
      'cxNc', fm.partially_paid_cancelled_breakdown_cx_nc,
      'productColorChange', fm.partially_paid_cancelled_breakdown_product_color_change,
      'c2pCancelled', fm.partially_paid_cancelled_breakdown_c2p_cancelled
    ),
    'netOrders', fm.partially_paid_net_orders,
    'delivered', fm.partially_paid_delivered,
    'deliveredPercent', fm.partially_paid_delivered_percent,
    'rto', fm.partially_paid_rto,
    'rtoPercent', fm.partially_paid_rto_percent,
    'openOrders', fm.partially_paid_open_orders
  ),
  'overall', jsonb_build_object(
    'rawCancelled', fm.overall_raw_cancelled,
    'cancelledExcludedRto', fm.overall_cancelled_excluded_rto,
    'cancelledExcludedC2p', fm.overall_cancelled_excluded_c2p,
    'cancelledExcludedBoth', fm.overall_cancelled_excluded_both,
    'cancelledExcludedTotal', fm.overall_cancelled_excluded_total,
    'delivered', fm.overall_delivered,
    'deliveredPercent', fm.overall_delivered_percent,
    'cancelled', fm.overall_cancelled,
    'cancelledPercent', fm.overall_cancelled_percent,
    'cancelledBreakdown', jsonb_build_object(
      'pincodeNonfunctional', fm.cancelled_breakdown_pincode_nonfunctional,
      'offerNotApplied', fm.cancelled_breakdown_offer_not_applied,
      'customerCancelled', fm.cancelled_breakdown_customer_cancelled,
      'codCancelled', fm.cancelled_breakdown_cod_cancelled,
      'cxNc', fm.cancelled_breakdown_cx_nc,
      'productColorChange', fm.cancelled_breakdown_product_color_change,
      'c2pCancelled', fm.cancelled_breakdown_c2p_cancelled
    ),
    'rto', fm.overall_rto,
    'rtoPercent', fm.overall_rto_percent,
    'openOrders', fm.open_orders
  ),
  'dailyTrend', dj.value,
  'targets', tj.value,
  'reconciliation', jsonb_build_object(
    'paymentSplitMatches',
      fm.total_orders = (fm.cod_orders + fm.prepaid_orders + fm.partially_paid_orders + fm.undefined_payment_orders),
    'overallNetMatches',
      fm.net_orders = (fm.overall_delivered + fm.overall_rto + fm.open_orders),
    'prepaidNetMatches',
      fm.prepaid_net_orders = (fm.prepaid_delivered + fm.prepaid_rto + fm.prepaid_open_orders),
    'partiallyPaidNetMatches',
      fm.partially_paid_net_orders = (fm.partially_paid_delivered + fm.partially_paid_rto + fm.partially_paid_open_orders),
    'codNetMatches',
      fm.cod_net_orders = (fm.cod_delivered + fm.cod_rto + fm.cod_open_orders)
  )
)
from params p
cross join final_metrics fm
cross join daily_json dj
cross join targets_json tj;
$$;

create or replace function public.save_founder_orders_targets(
  p_effective_from date,
  p_delivered_target numeric,
  p_cancelled_target numeric,
  p_rto_target numeric,
  p_notes text default null,
  p_created_by_user_id uuid default null,
  p_created_by_name text default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_now timestamptz := now();
  v_latest_effective_from date;
begin
  if p_effective_from is null then
    raise exception 'effective_from is required';
  end if;

  if p_delivered_target is null or p_cancelled_target is null or p_rto_target is null then
    raise exception 'all target values are required';
  end if;

  select max(t.effective_from)
  into v_latest_effective_from
  from public.founder_dashboard_targets t
  where t.dashboard_name = 'ORDERS';

  if v_latest_effective_from is not null and p_effective_from <= v_latest_effective_from then
    raise exception 'effective_from must be later than the latest saved target version';
  end if;

  update public.founder_dashboard_targets
  set
    effective_until = p_effective_from - 1,
    updated_at = v_now
  where dashboard_name = 'ORDERS'
    and effective_until is null;

  insert into public.founder_dashboard_targets (
    dashboard_name,
    kpi_key,
    target_value,
    target_direction,
    effective_from,
    effective_until,
    notes,
    created_by_user_id,
    created_by_name,
    created_at,
    updated_at
  )
  values
    ('ORDERS', 'overall_delivered_percent', p_delivered_target, 'HIGHER_IS_BETTER', p_effective_from, null, p_notes, p_created_by_user_id, p_created_by_name, v_now, v_now),
    ('ORDERS', 'overall_cancelled_percent', p_cancelled_target, 'LOWER_IS_BETTER', p_effective_from, null, p_notes, p_created_by_user_id, p_created_by_name, v_now, v_now),
    ('ORDERS', 'overall_rto_percent', p_rto_target, 'LOWER_IS_BETTER', p_effective_from, null, p_notes, p_created_by_user_id, p_created_by_name, v_now, v_now);

  return jsonb_build_object(
    'dashboardName', 'ORDERS',
    'effectiveFrom', p_effective_from,
    'notes', p_notes,
    'createdByUserId', p_created_by_user_id,
    'createdByName', p_created_by_name,
    'createdAt', v_now
  );
end;
$$;

alter table public.founder_dashboard_targets enable row level security;

revoke all on table public.founder_dashboard_targets from public;
revoke all on table public.founder_dashboard_targets from anon;
revoke all on table public.founder_dashboard_targets from authenticated;
grant select, insert, update on table public.founder_dashboard_targets to service_role;

grant usage, select on sequence public.founder_dashboard_targets_id_seq to service_role;

revoke all on function public.get_founder_orders_dashboard(date, date) from public;
revoke all on function public.get_founder_orders_dashboard(date, date) from anon;
revoke all on function public.get_founder_orders_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_orders_dashboard(date, date) to service_role;

revoke all on function public.save_founder_orders_targets(date, numeric, numeric, numeric, text, uuid, text) from public;
revoke all on function public.save_founder_orders_targets(date, numeric, numeric, numeric, text, uuid, text) from anon;
revoke all on function public.save_founder_orders_targets(date, numeric, numeric, numeric, text, uuid, text) from authenticated;
grant execute on function public.save_founder_orders_targets(date, numeric, numeric, numeric, text, uuid, text) to service_role;
