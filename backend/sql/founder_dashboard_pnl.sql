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
base_orders as (
  select
    f.order_id_clean,
    f.order_total,
    f.order_date_ist,
    coalesce(f.current_is_cancelled, false) as raw_is_cancelled,
    coalesce(f.current_is_rto, false) as is_rto,
    coalesce(f.current_is_delivered, false) as raw_is_delivered,
    coalesce(f.is_c2p, false) as is_c2p,
    coalesce(f.refreshed_at, now()) as refreshed_at
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist >= p.start_date
    and f.order_date_ist <= p.end_date
),
classified_orders as (
  select
    bo.order_id_clean,
    coalesce(bo.order_total, 0)::numeric(14, 2) as order_total,
    bo.order_date_ist,
    bo.raw_is_cancelled,
    bo.is_rto,
    bo.is_c2p,
    (bo.raw_is_cancelled and not bo.is_rto and not bo.is_c2p) as actual_is_cancelled,
    (bo.raw_is_delivered and not bo.is_rto and not bo.raw_is_cancelled) as is_delivered,
    bo.refreshed_at
  from base_orders bo
),
shopify_order_rows as (
  select distinct on (order_key)
    order_key,
    coalesce(nullif(trim(s.taxes::text), ''), '0')::numeric(14, 2) as taxes,
    nullif(trim(coalesce(s.lineitem_sku_details, '')), '') as lineitem_sku_details,
    s.updated_at,
    s.created_at,
    s.auto_id
  from (
    select
      coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_key,
      s.taxes,
      s.lineitem_sku_details,
      s.updated_at,
      s.created_at,
      s.auto_id
    from public.shopify s
    join classified_orders co
      on co.order_id_clean = coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', ''))
  ) s
  where s.order_key is not null
  order by s.order_key, s.updated_at desc nulls last, s.created_at desc nulls last, s.auto_id desc
),
orders_with_shopify as (
  select
    co.order_id_clean,
    co.order_total,
    co.order_date_ist,
    co.raw_is_cancelled,
    co.is_rto,
    co.is_c2p,
    co.actual_is_cancelled,
    co.is_delivered,
    co.refreshed_at,
    coalesce(sor.taxes, 0)::numeric(14, 2) as taxes,
    sor.lineitem_sku_details
  from classified_orders co
  left join shopify_order_rows sor
    on sor.order_key = co.order_id_clean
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
    coalesce(sum(taxes) filter (where is_delivered), 0)::numeric(14, 2) as delivered_gst,
    max(refreshed_at) as last_refreshed_at
  from orders_with_shopify
),
eligible_piece_orders as (
  select
    ows.order_id_clean,
    ows.lineitem_sku_details
  from orders_with_shopify ows
  where not ows.actual_is_cancelled
    and not ows.is_rto
),
split_line_items as (
  select
    epo.order_id_clean,
    trim(x.line_item_text) as line_item_text
  from eligible_piece_orders epo
  cross join lateral regexp_split_to_table(coalesce(epo.lineitem_sku_details, ''), '\s*,\s*') as x(line_item_text)
),
parsed_line_items as (
  select
    sli.order_id_clean,
    (m[2])::numeric as qty
  from split_line_items sli
  cross join lateral regexp_match(
    replace(sli.line_item_text, 'Ãƒâ€”', 'x'),
    '^\s*(.*?)\s*x\s*([0-9]+(?:\.[0-9]+)?)\s*$'
  ) as m
),
order_piece_totals as (
  select
    epo.order_id_clean,
    coalesce(sum(pli.qty), 0)::numeric as pieces,
    count(pli.qty)::int as parsed_lines
  from eligible_piece_orders epo
  left join parsed_line_items pli
    on pli.order_id_clean = epo.order_id_clean
  group by epo.order_id_clean
),
qty_bucket_rollup as (
  select
    case
      when opt.parsed_lines = 0 or opt.pieces <= 0 then 'unknown'
      when opt.pieces = 1 then '1'
      when opt.pieces = 2 then '2'
      when opt.pieces = 3 then '3'
      else '4plus'
    end as bucket,
    count(*)::int as orders,
    coalesce(sum(case when opt.parsed_lines = 0 or opt.pieces <= 0 then 0 else opt.pieces end), 0)::numeric as pieces
  from order_piece_totals opt
  group by 1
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
  select coalesce(sum(case when opt.parsed_lines = 0 or opt.pieces <= 0 then 0 else opt.pieces end), 0)::numeric as total_pieces_sold
  from order_piece_totals opt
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
