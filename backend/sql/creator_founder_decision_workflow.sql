-- Founder-first quote review and employee response cycle for creator works.
-- Apply manually after reviewing the target Supabase database.
begin;

alter table public.creator_works
  add column if not exists founder_decision_type text,
  add column if not exists founder_offer_price numeric(12,2),
  add column if not exists founder_decision_note text,
  add column if not exists team_response_status text,
  add column if not exists team_counter_price numeric(12,2),
  add column if not exists team_response_note text,
  add column if not exists team_response_by uuid references public.employee_users(id),
  add column if not exists team_response_at timestamptz;

alter table public.creator_works
  add constraint creator_works_decision_type_check
    check (founder_decision_type is null or founder_decision_type in ('initial_quote', 'founder_offer', 'team_counter')),
  add constraint creator_works_team_response_check
    check (team_response_status is null or team_response_status in ('pending', 'accepted', 'countered', 'rejected'));

create index if not exists creator_works_founder_decision_type_idx
  on public.creator_works (founder_decision_type, created_at desc)
  where founder_decision = 'pending';

update public.creator_works w
set founder_decision = 'pending', founder_decision_type = 'initial_quote'
from public.influencers i
where w.legacy_influencer_id = i.id
  and w.founder_decision is null
  and coalesce(i.approach_completed, false)
  and i.quotation is not null
  and coalesce(i.quotation_status, 'pending') not in ('accepted', 'declined')
  and coalesce(i.negotiation_decision, '') not in ('awaiting_founder_confirmation', 'founder_confirmed', 'rejected');

update public.creator_works w
set founder_decision_type = 'team_counter'
from public.influencers i
where w.legacy_influencer_id = i.id
  and w.founder_decision = 'pending'
  and (i.negotiation_decision = 'awaiting_founder_confirmation'
    or (i.negotiation_decision = 'above_closing_rate' and i.negotiation_next_action = 'send_request_to_anshul'));

-- Keep Approach saves in the founder queue. Do not overwrite a later decision
-- when a legacy workflow row is updated by another stage.
create or replace function public.sync_creator_work_from_legacy_influencer()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.creator_works w
  set work_data = to_jsonb(new),
      work_status = case
        when new.quotation_status = 'declined' then 'rejected'
        when coalesce(new.payment_invoice_path, '') <> '' then 'payment_complete'
        when new.execution_saved_at is not null then 'execution_complete'
        when coalesce(new.negotiation_completed, false) then 'negotiation_complete'
        when coalesce(new.approach_completed, false) then 'approach_complete'
        else 'not_started'
      end,
      founder_decision = case
        when new.quotation_status = 'declined' then 'rejected'
        when new.negotiation_decision = 'awaiting_founder_confirmation'
          or (new.negotiation_decision = 'above_closing_rate' and new.negotiation_next_action = 'send_request_to_anshul') then 'pending'
        when new.negotiation_decision = 'founder_confirmed' then 'approved'
        when coalesce(new.approach_completed, false) and w.founder_decision is null
          and coalesce(new.quotation_status, 'pending') not in ('accepted', 'declined') then 'pending'
        else w.founder_decision
      end,
      founder_decision_type = case
        when new.quotation_status = 'declined' then w.founder_decision_type
        when new.negotiation_decision = 'awaiting_founder_confirmation'
          or (new.negotiation_decision = 'above_closing_rate' and new.negotiation_next_action = 'send_request_to_anshul') then 'team_counter'
        when new.negotiation_decision = 'founder_confirmed' then w.founder_decision_type
        when coalesce(new.approach_completed, false) and w.founder_decision is null
          and coalesce(new.quotation_status, 'pending') not in ('accepted', 'declined') then 'initial_quote'
        else w.founder_decision_type
      end,
      founder_decision_by = case when new.quotation_status = 'declined' then new.rejected_by
        when new.negotiation_decision = 'founder_confirmed' then new.founder_confirmed_by else w.founder_decision_by end,
      founder_decision_at = coalesce(new.rejected_at, new.founder_confirmed_at, w.founder_decision_at),
      founder_rejection_reason = coalesce(new.rejection_reason, w.founder_rejection_reason),
      updated_at = now()
  where w.legacy_influencer_id = new.id;
  update public.creator_profiles p
  set relationship_status = case when exists (
        select 1 from public.creator_works active_work
        where active_work.creator_profile_id = p.id
          and active_work.work_status not in ('payment_complete', 'cancelled', 'rejected')
      ) then 'currently_working' else 'previously_worked' end,
      updated_at = now()
  where p.id = (select creator_profile_id from public.creator_works where legacy_influencer_id = new.id);
  return new;
end;
$$;

revoke all on function public.sync_creator_work_from_legacy_influencer() from public, anon, authenticated;
commit;
