drop function if exists public.get_founder_products_dashboard(date, date);
drop index if exists public.idx_report_order_facts_founder_products;
drop index if exists public.idx_shopify_founder_products_lookup;
drop index if exists public.idx_shopify_founder_products_range_lookup;
drop index if exists public.idx_shopify_founder_products_order_lookup;

create index if not exists idx_product_map_items_sku_code
  on public.product_map_items (sku_code);

create index if not exists idx_report_order_facts_founder_products
  on public.report_order_facts (order_date_ist desc, order_id_clean)
  where current_is_delivered = true
    and current_is_rto = false
    and current_is_cancelled = false;

create index if not exists idx_shopify_founder_products_order_lookup
  on public.shopify (
    (
      coalesce(
        nullif(trim(order_id_clean), ''),
        replace(replace(name, '#', ''), ' ', '')
      )
    ),
    created_at
  )
  include (lineitem_sku_details)
  where cancelled_at is null
    and coalesce(trim(name), '') !~* '^EX-'
    and nullif(trim(coalesce(lineitem_sku_details, '')), '') is not null;

create or replace function public.get_founder_products_dashboard(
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
delivered_orders as (
  select
    f.order_id_clean,
    max(f.refreshed_at) as facts_last_refreshed_at
  from public.report_order_facts f
  where f.order_id_clean is not null
    and f.order_date_ist >= p_start_date
    and f.order_date_ist <= p_end_date
    and f.current_is_delivered = true
    and f.current_is_rto = false
    and f.current_is_cancelled = false
  group by f.order_id_clean
),
valid_line_items as (
  select
    coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', '')) as order_id_clean,
    trim(s.lineitem_sku_details) as lineitem_sku_details
  from public.shopify s
  join delivered_orders d
    on d.order_id_clean = coalesce(nullif(trim(s.order_id_clean), ''), replace(replace(s.name, '#', ''), ' ', ''))
  where s.created_at >= (p_start_date::timestamp at time zone 'Asia/Kolkata')
    and s.created_at < ((p_end_date + 1)::timestamp at time zone 'Asia/Kolkata')
    and s.cancelled_at is null
    and coalesce(trim(s.name), '') !~* '^EX-'
    and nullif(trim(coalesce(s.lineitem_sku_details, '')), '') is not null
),
split_line_items as (
  select
    v.order_id_clean,
    trim(x.line_item_text) as line_item_text
  from valid_line_items v
  cross join lateral regexp_split_to_table(v.lineitem_sku_details, '\s*,\s*') as x(line_item_text)
),
parsed_line_items as (
  select
    trim(m[1]) as parsed_sku,
    (m[2])::numeric as ordered_qty
  from split_line_items s
  cross join lateral regexp_match(
    replace(replace(s.line_item_text, chr(215), 'x'), 'X', 'x'),
    '^\s*(.*?)\s*(?:x|\*)\s*([0-9]+(?:\.[0-9]+)?)\s*$'
  ) as m
),
component_sales as (
  select
    coalesce(nullif(trim(m.category), ''), 'uncategorized') as category,
    m.component_sku_code as product_sku,
    m.component_name as product_name,
    (p.ordered_qty * m.quantity::numeric) as qty_sold
  from parsed_line_items p
  join public.product_map_items m
    on m.sku_code = p.parsed_sku
),
sku_sales as (
  select
    cs.product_sku,
    cs.product_name,
    sum(cs.qty_sold) as qty_sold
  from component_sales cs
  group by cs.product_sku, cs.product_name
),
category_sales as (
  select
    cs.category,
    sum(cs.qty_sold) as qty_sold
  from component_sales cs
  group by cs.category
),
totals as (
  select
    coalesce(sum(ss.qty_sold), 0) as total_units,
    count(*)::int as sku_count
  from sku_sales ss
),
category_totals as (
  select count(*)::int as category_count
  from category_sales
),
facts_refresh as (
  select max(d.facts_last_refreshed_at) as last_refreshed_at
  from delivered_orders d
),
sku_sales_json as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'productSku', ss.product_sku,
        'productName', ss.product_name,
        'qtySold', ss.qty_sold
      )
      order by ss.qty_sold desc, ss.product_sku asc
    ),
    '[]'::jsonb
  ) as value
  from sku_sales ss
),
category_sales_json as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'category', cs.category,
        'qtySold', cs.qty_sold
      )
      order by cs.qty_sold desc, cs.category asc
    ),
    '[]'::jsonb
  ) as value
  from category_sales cs
)
select jsonb_build_object(
  'dateRange', jsonb_build_object(
    'startDate', p.start_date,
    'endDate', p.end_date,
    'appliedTimezone', p.applied_timezone,
    'lastRefreshedAt', coalesce(fr.last_refreshed_at, p.last_refreshed_at)
  ),
  'totals', jsonb_build_object(
    'totalUnits', t.total_units,
    'skuCount', t.sku_count,
    'categoryCount', ct.category_count
  ),
  'skuSales', ssj.value,
  'categorySales', csj.value
)
from params p
cross join totals t
cross join category_totals ct
cross join facts_refresh fr
cross join sku_sales_json ssj
cross join category_sales_json csj;
$$;

revoke all on function public.get_founder_products_dashboard(date, date) from public;
revoke all on function public.get_founder_products_dashboard(date, date) from anon;
revoke all on function public.get_founder_products_dashboard(date, date) from authenticated;
grant execute on function public.get_founder_products_dashboard(date, date) to service_role;
