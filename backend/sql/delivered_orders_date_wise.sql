-- Date-wise Founder-style delivered order count from December through today.
-- Change p_start_date when a different December is required.
-- Founder-style delivered count = all created orders minus cancelled and RTO orders.
-- Therefore current_is_delivered is intentionally not used here.

with params as (
  select
    date '2025-12-01' as p_start_date,
    current_date as p_end_date
)
select
  f.order_date_ist as order_date,
  count(distinct f.order_id_clean)::int as delivered_order_count
from public.report_order_facts f
cross join params p
where f.order_date_ist >= p.p_start_date
  and f.order_date_ist <= p.p_end_date
  and coalesce(f.current_is_rto, false) = false
  and coalesce(f.current_is_cancelled, false) = false
group by f.order_date_ist
order by f.order_date_ist;
