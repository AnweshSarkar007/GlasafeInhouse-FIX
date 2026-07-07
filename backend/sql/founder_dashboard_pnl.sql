drop function if exists public.get_founder_pnl_dashboard(date, date);

create or replace function public.get_founder_pnl_dashboard(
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
    now() as fallback_last_refreshed_at
),
ist_bounds as (
  select
    (p.start_date::timestamp at time zone 'Asia/Kolkata') as ts_start,
    ((p.end_date + 1)::timestamp at time zone 'Asia/Kolkata') as ts_end_exclusive
  from params p
),
base_orders as (
  select
    f.order_id_clean,
    coalesce(f.order_total, 0)::numeric(14, 2) as order_total,
    coalesce(f.shopify_lineitem_qty_total, 0)::numeric(14, 2) as pieces,
    coalesce(f.shopify_lineitem_qty_parsed_count, 0)::int as parsed_lines,
    coalesce(f.current_is_cancelled, false) as raw_is_cancelled,
    coalesce(f.current_is_rto, false) as is_rto,
    coalesce(f.current_is_delivered, false) as raw_is_delivered,
    coalesce(f.is_c2p, false) as is_c2p,
    coalesce(f.refreshed_at, now()) as refreshed_at
  from public.report_order_facts f
  cross join ist_bounds b
  where f.order_date >= b.ts_start
    and f.order_date < b.ts_end_exclusive
),
classified_orders as (
  select
    bo.order_id_clean,
    bo.order_total,
    bo.pieces,
    bo.parsed_lines,
    bo.raw_is_cancelled,
    bo.is_rto,
    bo.raw_is_delivered,
    bo.is_c2p,
    (bo.raw_is_cancelled and not bo.is_rto and not bo.is_c2p) as actual_is_cancelled,
    (bo.raw_is_delivered and not bo.is_rto and not bo.raw_is_cancelled) as is_delivered,
    bo.refreshed_at
  from base_orders bo
),
order_metrics as (
  select
    count(*)::int as total_orders,
    count(*) filter (where actual_is_cancelled)::int as cancelled_orders,
    count(*) filter (where is_delivered)::int as delivered_orders,
    count(*) filter (where is_rto)::int as rto_orders,
    count(*) filter (where not actual_is_cancelled)::int as net_orders,
    coalesce(sum(order_total) filter (where not actual_is_cancelled), 0)::numeric(14, 2) as total_sales_net,
    coalesce(sum(order_total) filter (where is_delivered), 0)::numeric(14, 2) as delivered_sales,
    round(coalesce(sum(order_total) filter (where is_delivered), 0) * 18 / 118, 2)::numeric(14, 2) as delivered_gst,
    max(refreshed_at) as last_refreshed_at
  from classified_orders
),
eligible_piece_orders as (
  select
    co.order_id_clean,
    co.pieces,
    co.parsed_lines
  from classified_orders co
  where not co.actual_is_cancelled
    and not co.is_rto
),
order_piece_totals as (
  select
    epo.order_id_clean,
    case
      when epo.parsed_lines = 0 or epo.pieces <= 0 then 'unknown'
      when epo.pieces = 1 then '1'
      when epo.pieces = 2 then '2'
      when epo.pieces = 3 then '3'
      else '4plus'
    end as bucket,
    epo.pieces
  from eligible_piece_orders epo
),
qty_bucket_rollup as (
  select
    bucket,
    count(*)::int as orders,
    coalesce(sum(case when bucket = 'unknown' then 0 else pieces end), 0)::numeric as pieces
  from order_piece_totals
  group by bucket
),
qty_bucket_seed as (
  select *
  from (values
    ('1'::text, 1),
    ('2'::text, 2),
    ('3'::text, 3),
    ('4plus'::text, 4),
    ('unknown'::text, 5)
  ) as v(bucket, sort_order)
),
qty_buckets_json as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'bucket', qbs.bucket,
        'orders', coalesce(qbr.orders, 0),
        'pieces', coalesce(qbr.pieces, 0)
      )
      order by qbs.sort_order
    ),
    '[]'::jsonb
  ) as value
  from qty_bucket_seed qbs
  left join qty_bucket_rollup qbr
    on qbr.bucket = qbs.bucket
),
piece_totals as (
  select coalesce(sum(case when bucket = 'unknown' then 0 else pieces end), 0)::numeric as total_pieces_sold
  from order_piece_totals
)
select jsonb_build_object(
  'appliedRange', jsonb_build_object(
    'startDate', p.start_date,
    'endDate', p.end_date
  ),
  'appliedTimezone', p.applied_timezone,
  'lastRefreshedAt', coalesce(om.last_refreshed_at, p.fallback_last_refreshed_at),
  'orders', jsonb_build_object(
    'total', om.total_orders,
    'cancelled', om.cancelled_orders,
    'delivered', om.delivered_orders,
    'rto', om.rto_orders,
    'netOrders', om.net_orders
  ),
  'sales', jsonb_build_object(
    'totalSalesNet', om.total_sales_net,
    'deliveredSales', om.delivered_sales,
    'deliveredGst', om.delivered_gst,
    'basicSales', (om.delivered_sales - om.delivered_gst)
  ),
  'pieces', jsonb_build_object(
    'totalPiecesSold', pt.total_pieces_sold
  ),
  'qtyBuckets', qbj.value
)
from params p
cross join order_metrics om
cross join piece_totals pt
cross join qty_buckets_json qbj;
$$;

revoke all on function public.get_founder_pnl_dashboard(date, date) from public;
revoke all on function public.get_founder_pnl_dashboard(date, date) from anon;
revoke all on function public.get_founder_pnl_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_pnl_dashboard(date, date) to service_role;
