-- City-wise Founder-style delivered order count from December through today.
-- Change p_start_date when a different December is required.
-- City is read from master_orders, the canonical order-city source.
-- Founder-style delivered count = all created orders minus cancelled and RTO orders.

with params as (
  select
    date '2025-12-01' as p_start_date,
    current_date as p_end_date
)
select
  coalesce(nullif(trim(m.city), ''), 'Unknown') as city,
  count(distinct f.order_id_clean)::int as delivered_order_count
from public.report_order_facts f
left join public.master_orders m
  on m.order_id_clean = f.order_id_clean
cross join params p
where f.order_date_ist >= p.p_start_date
  and f.order_date_ist <= p.p_end_date
  and coalesce(f.current_is_rto, false) = false
  and coalesce(f.current_is_cancelled, false) = false
group by coalesce(nullif(trim(m.city), ''), 'Unknown')
order by delivered_order_count desc, city;
