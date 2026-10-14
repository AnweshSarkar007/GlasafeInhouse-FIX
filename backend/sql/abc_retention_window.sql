-- Supporting indexes for the ABC retention-window eligibility checks.
-- Apply this file before the updated get/save ABC RPC definitions.
create index if not exists idx_shopify_abc_retention_email_created
  on public.shopify (lower(trim(email)), created_at)
  where nullif(trim(coalesce(email, '')), '') is not null;

create index if not exists idx_shopify_abc_retention_phone_created
  on public.shopify (
    (right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10)),
    created_at
  )
  where nullif(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), '') is not null;

create index if not exists idx_shopify_abc_retention_billing_phone_created
  on public.shopify (
    (right(regexp_replace(coalesce(billing_phone, ''), '[^0-9]', '', 'g'), 10)),
    created_at
  )
  where nullif(regexp_replace(coalesce(billing_phone, ''), '[^0-9]', '', 'g'), '') is not null;

create index if not exists idx_shopify_abc_retention_shipping_phone_created
  on public.shopify (
    (right(regexp_replace(coalesce(shipping_phone, ''), '[^0-9]', '', 'g'), 10)),
    created_at
  )
  where nullif(regexp_replace(coalesce(shipping_phone, ''), '[^0-9]', '', 'g'), '') is not null;

notify pgrst, 'reload schema';
