create table if not exists public.shopify_customers (
  customer_id bigint primary key,
  customer_name text,
  email text,
  phone text,
  total_spent numeric(12,2) not null default 0,
  average_order_value numeric(12,2) not null default 0,
  lifetime_value numeric(12,2) not null default 0,
  store_credit numeric(12,2) not null default 0,
  first_order_date timestamptz,
  last_order_date timestamptz,
  cod_orders integer not null default 0,
  prepaid_orders integer not null default 0,
  preferred_payment_method text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.shopify
  add column if not exists customer_id bigint;

create index if not exists idx_shopify_customers_customer_id
  on public.shopify_customers (customer_id);

create index if not exists idx_shopify_customers_email
  on public.shopify_customers (email);

create index if not exists idx_shopify_customers_phone
  on public.shopify_customers (phone);

create index if not exists idx_shopify_customer_id
  on public.shopify (customer_id);
