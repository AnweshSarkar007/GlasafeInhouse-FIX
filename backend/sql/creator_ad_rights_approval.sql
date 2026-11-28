-- Per-row Founder approval for Payment AD Rights. Apply manually in Supabase.
alter table public.influencers
  add column if not exists payment_ad_rights_approval jsonb not null default '[]'::jsonb;

comment on column public.influencers.payment_ad_rights_approval is
  'Per-entry Founder approval state and immutable approved AD Rights rate/month values.';
