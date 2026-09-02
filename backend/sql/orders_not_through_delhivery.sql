-- Orders from December through today whose Shopify delivery partner is not Delhivery.
-- Order number, AWB, and final status are read from the latest Shopify row.
-- Change p_start_date when a different December is required.

with params as (
  select
    date '2025-12-01' as p_start_date,
    current_date as p_end_date
), latest_shopify as (
  select distinct on (s.order_id_clean)
    s.order_id_clean,
    s.name as order_no,
    s.tracking_number as awb,
    s.current_status as final_status,
    s.delivery_partner,
    s.created_at,
    s.updated_at
  from public.shopify s
  cross join params p
  where s.order_id_clean is not null
    and s.created_at >= (p.p_start_date::timestamp at time zone 'Asia/Kolkata')
    and s.created_at < ((p.p_end_date + 1)::timestamp at time zone 'Asia/Kolkata')
  order by
    s.order_id_clean,
    s.updated_at desc nulls last,
    s.created_at desc nulls last,
    s.auto_id desc
)
select
  ls.order_no,
  ls.order_id_clean,
  ls.awb,
  ls.final_status,
  ls.delivery_partner,
  ls.created_at
from latest_shopify ls
where not exists (
  select 1
  from public.delhivery d
  where trim(coalesce(d.reference_no, '')) = trim(ls.order_id_clean)
)
  and upper(trim(coalesce(ls.delivery_partner, ''))) not like '%DELHIVERY%'
order by ls.created_at, ls.order_no;
