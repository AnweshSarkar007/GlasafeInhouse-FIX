-- Founder approval is created only when a handler explicitly submits a
-- Negotiation quotation for review. Approach completion is not an approval.
-- Apply manually after reviewing the target Supabase database.
begin;

update public.creator_works w
set founder_decision = case
      when i.negotiation_decision = 'awaiting_founder_confirmation'
        or (i.negotiation_decision = 'above_closing_rate' and i.negotiation_next_action = 'send_request_to_anshul') then 'pending'
      when i.negotiation_decision in ('founder_confirmed', 'team_accepted') then 'approved'
      else null
    end,
    founder_decision_type = case
      when i.negotiation_decision = 'awaiting_founder_confirmation'
        or (i.negotiation_decision = 'above_closing_rate' and i.negotiation_next_action = 'send_request_to_anshul') then 'team_counter'
      else null
    end,
    founder_offer_price = case
      when i.negotiation_decision = 'awaiting_founder_confirmation'
        or (i.negotiation_decision = 'above_closing_rate' and i.negotiation_next_action = 'send_request_to_anshul') then w.founder_offer_price
      else null
    end
from public.influencers i
where w.legacy_influencer_id = i.id
  and w.founder_decision_type = 'initial_quote'
  and w.founder_decision = 'pending';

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
        when new.negotiation_decision in ('founder_confirmed', 'team_accepted') then 'approved'
        else w.founder_decision
      end,
      founder_decision_type = case
        when new.quotation_status = 'declined' then w.founder_decision_type
        when new.negotiation_decision = 'awaiting_founder_confirmation'
          or (new.negotiation_decision = 'above_closing_rate' and new.negotiation_next_action = 'send_request_to_anshul') then 'team_counter'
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
