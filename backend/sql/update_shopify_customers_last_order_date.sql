drop function if exists public.update_shopify_customers_last_order_date(bigint[]);
drop function if exists public.update_shopify_customers_last_order_date(bigint[], timestamptz, timestamptz);

create or replace function public.update_shopify_customers_last_order_date(
  p_customer_ids bigint[] default null,
  p_created_at_start timestamptz default null,
  p_created_at_end timestamptz default null
)
returns integer
language sql
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
with target_customers as (
  select
    sc.customer_id,
    lower(trim(coalesce(sc.email, ''))) as normalized_email
  from public.shopify_customers sc
  where p_customer_ids is null
     or sc.customer_id = any(p_customer_ids)
),
direct_latest_orders as (
  select
    s.customer_id,
    max(s.created_at) as last_order_date
  from public.shopify s
  join target_customers tc
    on tc.customer_id = s.customer_id
  where s.customer_id is not null
    and (p_created_at_start is null or s.created_at >= p_created_at_start)
    and (p_created_at_end is null or s.created_at < p_created_at_end)
  group by s.customer_id
),
email_fallback_latest_orders as (
  select
    tc.customer_id,
    max(s.created_at) as last_order_date
  from target_customers tc
  join public.shopify s
    on lower(trim(coalesce(s.email, ''))) = tc.normalized_email
  where tc.normalized_email <> ''
    and s.customer_id is null
    and nullif(trim(coalesce(s.email, '')), '') is not null
    and (p_created_at_start is null or s.created_at >= p_created_at_start)
    and (p_created_at_end is null or s.created_at < p_created_at_end)
  group by tc.customer_id
),
resolved_latest_orders as (
  select
    customer_id,
    max(last_order_date) as last_order_date
  from (
    select customer_id, last_order_date from direct_latest_orders
    union all
    select customer_id, last_order_date from email_fallback_latest_orders
  ) attributed_orders
  group by customer_id
),
updated_customers as (
  update public.shopify_customers sc
  set last_order_date = case
    when p_created_at_start is null and p_created_at_end is null then rlo.last_order_date
    else greatest(sc.last_order_date, rlo.last_order_date)
  end
  from resolved_latest_orders rlo
  where sc.customer_id = rlo.customer_id
    and sc.last_order_date is distinct from case
      when p_created_at_start is null and p_created_at_end is null then rlo.last_order_date
      else greatest(sc.last_order_date, rlo.last_order_date)
    end
  returning 1
)
select count(*)::integer
from updated_customers;
$function$;
