alter table if exists public.shopify_customers
  drop column if exists lifetime_value,
  drop column if exists first_order_date,
  drop column if exists last_order_date,
  drop column if exists cod_orders,
  drop column if exists prepaid_orders,
  drop column if exists preferred_payment_method;
