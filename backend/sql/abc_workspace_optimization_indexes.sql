-- ABC workspace query support indexes.
-- Supabase SQL Editor wraps a multi-statement submission in a transaction.
-- Run EACH CREATE INDEX CONCURRENTLY statement separately, as its own
-- SQL Editor execution. Do not select/run the whole file at once.
-- These indexes are additive and are safe to retain during RPC rollback.

create index concurrently if not exists idx_abc_leads_phone_created_id
  on public.abc_leads (phone_normalized, lead_created_at, id);

create index concurrently if not exists idx_abc_leads_email_created_id
  on public.abc_leads (email_normalized, lead_created_at, id);

create index concurrently if not exists idx_abc_lead_actions_save_actor_worked_lead
  on public.abc_lead_actions (actor_user_id, worked_at desc, abc_lead_id)
  where action_type = 'SAVE_OUTCOME';

-- Run separately after all three indexes are complete:
-- analyze public.abc_leads;
-- analyze public.abc_lead_actions;
