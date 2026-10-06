drop function if exists public.get_founder_products_dashboard(date, date);
drop function if exists public.get_founder_products_dashboard(date, date, boolean);
drop function if exists public.get_founder_products_dashboard_uncached(date, date);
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

create or replace function public.get_founder_products_dashboard_uncached(
  p_start_date date,
  p_end_date date
)
returns jsonb
language sql
stable
security definer
set search_path = public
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
    s.id as shopify_row_id,
    s.line_items,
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
    v.shopify_row_id,
    v.line_items,
    v.order_id_clean,
    trim(x.line_item_text) as line_item_text
  from valid_line_items v
  cross join lateral regexp_split_to_table(v.lineitem_sku_details, '\s*,\s*') as x(line_item_text)
),
parsed_line_items as (
  select
    coalesce(
      nullif(nullif(trim(m[1]), ''), 'NO SKU'),
      nullif(trim(li.item->>'sku'), ''),
      case
        when coalesce(li.item->>'name', li.item->>'title', '') ilike '%(Soothing Slate)%' then 'GLS-CG-201'
        when coalesce(li.item->>'name', li.item->>'title', '') ilike '%(Tranquil Teal)%' then 'GLS-CG-202'
        when coalesce(li.item->>'name', li.item->>'title', '') ilike '%(Mellow Mist)%' then 'GLS-CG-203'
        else null
      end
    ) as parsed_sku,
    (m[2])::numeric as ordered_qty
  from split_line_items s
  cross join lateral regexp_match(
    replace(replace(s.line_item_text, chr(215), 'x'), 'X', 'x'),
    '^\s*(.*?)\s*(?:x|\*)\s*([0-9]+(?:\.[0-9]+)?)\s*$'
  ) as m
  left join lateral (
    select item
    from jsonb_array_elements(coalesce(s.line_items, '[]'::jsonb)) as line_items(item)
    where s.shopify_row_id like '%' || (item->>'id')
    limit 1
  ) li on true
),
component_sales as (
  select
    case
      when lower(trim(coalesce(m.category, ''))) in ('bottles', 'glass_bottles') then 'bottles'
      else coalesce(nullif(trim(m.category), ''), 'uncategorized')
    end as category,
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

create table if not exists public.founder_product_monthly_cache (
  month_start date primary key,
  dashboard jsonb not null,
  built_at timestamptz not null default now(),
  constraint founder_product_monthly_cache_month_chk
    check (month_start = date_trunc('month', month_start::timestamp)::date)
);

alter table public.founder_product_monthly_cache enable row level security;
revoke all on table public.founder_product_monthly_cache from public;
revoke all on table public.founder_product_monthly_cache from anon;
revoke all on table public.founder_product_monthly_cache from authenticated;
grant select, insert, update, delete on table public.founder_product_monthly_cache to service_role;

create or replace function public.get_founder_products_dashboard(
  p_start_date date,
  p_end_date date,
  p_force_refresh boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date;
  v_month_end date;
  v_effective_end date;
  v_month_dashboard jsonb;
  v_month_dashboards jsonb := '[]'::jsonb;
  v_now_ist date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Invalid founder products date range';
  end if;

  -- The UI selects whole calendar months (with the current month ending today).
  -- Preserve exact semantics for any other caller-provided date range.
  if p_start_date <> date_trunc('month', p_start_date::timestamp)::date
     or (p_end_date <> (date_trunc('month', p_end_date::timestamp) + interval '1 month - 1 day')::date
         and p_end_date <> v_now_ist) then
    return public.get_founder_products_dashboard_uncached(p_start_date, p_end_date);
  end if;

  v_month := date_trunc('month', p_start_date::timestamp)::date;
  while v_month <= p_end_date loop
    v_month_end := (v_month + interval '1 month - 1 day')::date;
    v_effective_end := least(v_month_end, p_end_date);

    -- Serialize refreshes of the same month so concurrent dashboard requests
    -- do not all run the expensive parsing query at once.
    perform pg_advisory_xact_lock(hashtext('founder-product-month'), hashtext(v_month::text));
    v_month_dashboard := null;

    -- Keep the open month live because deliveries and Shopify lines can change
    -- throughout the month. Completed months are durable and expire daily.
    if v_month < date_trunc('month', v_now_ist::timestamp)::date and not p_force_refresh then
      select c.dashboard into v_month_dashboard
      from public.founder_product_monthly_cache c
      where c.month_start = v_month
        and c.built_at > now() - interval '1 day';
    end if;

    if v_month_dashboard is null then
      v_month_dashboard := public.get_founder_products_dashboard_uncached(v_month, v_effective_end);
      if v_month < date_trunc('month', v_now_ist::timestamp)::date then
        insert into public.founder_product_monthly_cache (month_start, dashboard, built_at)
        values (v_month, v_month_dashboard, now())
        on conflict (month_start) do update
        set dashboard = excluded.dashboard,
            built_at = excluded.built_at;
      end if;
    end if;

    v_month_dashboards := v_month_dashboards || jsonb_build_array(v_month_dashboard);
    v_month := (v_month + interval '1 month')::date;
  end loop;

  return (
    with monthly as (
      select value as dashboard from jsonb_array_elements(v_month_dashboards)
    ), sku_rows as (
      select
        item->>'productSku' as product_sku,
        item->>'productName' as product_name,
        (item->>'qtySold')::numeric as qty_sold
      from monthly m
      cross join lateral jsonb_array_elements(coalesce(m.dashboard->'skuSales', '[]'::jsonb)) item
    ), sku_totals as (
      select product_sku, product_name, sum(qty_sold) as qty_sold
      from sku_rows group by product_sku, product_name
    ), category_rows as (
      select item->>'category' as category, (item->>'qtySold')::numeric as qty_sold
      from monthly m
      cross join lateral jsonb_array_elements(coalesce(m.dashboard->'categorySales', '[]'::jsonb)) item
    ), category_totals as (
      select category, sum(qty_sold) as qty_sold
      from category_rows group by category
    ), refreshed as (
      select max((dashboard->'dateRange'->>'lastRefreshedAt')::timestamptz) as last_refreshed_at
      from monthly
    )
    select jsonb_build_object(
      'dateRange', jsonb_build_object(
        'startDate', p_start_date,
        'endDate', p_end_date,
        'appliedTimezone', 'Asia/Kolkata',
        'lastRefreshedAt', coalesce(r.last_refreshed_at, now())
      ),
      'totals', jsonb_build_object(
        'totalUnits', coalesce((select sum(qty_sold) from sku_totals), 0),
        'skuCount', (select count(*)::int from sku_totals),
        'categoryCount', (select count(*)::int from category_totals)
      ),
      'skuSales', coalesce((
        select jsonb_agg(jsonb_build_object(
          'productSku', product_sku, 'productName', product_name, 'qtySold', qty_sold
        ) order by qty_sold desc, product_sku asc) from sku_totals
      ), '[]'::jsonb),
      'categorySales', coalesce((
        select jsonb_agg(jsonb_build_object('category', category, 'qtySold', qty_sold)
          order by qty_sold desc, category asc) from category_totals
      ), '[]'::jsonb)
    ) from refreshed r
  );
end;
$$;

revoke all on function public.get_founder_products_dashboard_uncached(date, date) from public;
revoke all on function public.get_founder_products_dashboard_uncached(date, date) from anon;
revoke all on function public.get_founder_products_dashboard_uncached(date, date) from authenticated;
grant execute on function public.get_founder_products_dashboard_uncached(date, date) to service_role;
revoke all on function public.get_founder_products_dashboard(date, date, boolean) from public;
revoke all on function public.get_founder_products_dashboard(date, date, boolean) from anon;
revoke all on function public.get_founder_products_dashboard(date, date, boolean) from authenticated;
grant execute on function public.get_founder_products_dashboard(date, date, boolean) to service_role;
