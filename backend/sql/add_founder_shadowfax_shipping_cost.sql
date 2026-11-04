alter table public.founder_monthly_inputs
  add column if not exists shipping_charges_shadowfax numeric(14,2) not null default 0;
