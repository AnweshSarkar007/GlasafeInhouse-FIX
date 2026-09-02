-- Hour-wise Founder-style delivered order count from December through today.
-- Hour buckets are based on order-created time in IST.
-- order_date is a timestamptz stored in UTC; convert it directly to IST.
-- Founder-style delivered count excludes cancelled and RTO orders; it does not
-- require current_is_delivered = true.

with params as (
  select
    date '2025-12-01' as p_start_date,
    current_date as p_end_date
), delivered_orders as (
  select
    f.order_id_clean,
    extract(
      hour from (f.order_date at time zone 'Asia/Kolkata')
    )::int as order_hour_ist
  from public.report_order_facts f
  cross join params p
  where f.order_date_ist >= p.p_start_date
    and f.order_date_ist <= p.p_end_date
    and coalesce(f.current_is_rto, false) = false
    and coalesce(f.current_is_cancelled, false) = false
)
select
  order_hour_ist,
  lpad(order_hour_ist::text, 2, '0') || ':00-' ||
    lpad(((order_hour_ist + 1) % 24)::text, 2, '0') || ':00' as hour_bucket_ist,
  count(distinct order_id_clean)::int as delivered_order_count
from delivered_orders
where order_hour_ist is not null
group by order_hour_ist
order by order_hour_ist;
