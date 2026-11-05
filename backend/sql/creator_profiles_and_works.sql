-- Additive creator/work split. Apply manually after reviewing the target DB.
-- Legacy influencer rows remain intact and are linked one-to-one to a work;
-- repeated usernames share one creator_profiles row. Work payloads preserve
-- every legacy workflow field and its storage paths during the transition.
begin;

create table public.creator_profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  instagram_profile_url text,
  instagram_username text not null check (length(btrim(instagram_username)) between 1 and 30),
  contact_number text,
  email text,
  manager_contact_number text,
  manager_email text,
  city text,
  content_categories text[] not null default '{}',
  content_language text,
  assigned_team_member_id uuid references public.employee_users(id),
  followers_count bigint not null default 0 check (followers_count >= 0),
  highest_reel_views bigint check (highest_reel_views >= 0),
  audience_location text,
  previously_worked boolean not null default false,
  total_amount_spent numeric(12,2) check (total_amount_spent >= 0),
  ads_running_currently integer check (ads_running_currently >= 0),
  creator_team text not null default 'SOCIAL' check (creator_team in ('SOCIAL', 'MARKETING')),
  relationship_status text not null default 'not_worked_yet' check (relationship_status in ('not_worked_yet', 'currently_working', 'previously_worked')),
  legacy_profile_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index creator_profiles_normalized_username_uidx
  on public.creator_profiles (lower(btrim(instagram_username)));

create table public.creator_works (
  id uuid primary key default gen_random_uuid(),
  creator_profile_id uuid not null references public.creator_profiles(id) on delete restrict,
  title text,
  work_brief text,
  work_status text not null default 'not_started',
  founder_decision text,
  founder_decision_by uuid references public.employee_users(id),
  founder_decision_at timestamptz,
  founder_rejection_reason text,
  legacy_influencer_id uuid unique references public.influencers(id) on delete set null,
  work_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index creator_works_creator_history_idx on public.creator_works (creator_profile_id, created_at desc, id);
create index creator_works_status_idx on public.creator_works (work_status, created_at desc);
create index creator_works_founder_queue_idx on public.creator_works (founder_decision, created_at desc)
  where founder_decision = 'pending';

alter table public.influencer_followups
  add column creator_profile_id uuid references public.creator_profiles(id) on delete set null;
alter table public.influencer_followups alter column influencer_id drop not null;
alter table public.influencer_followups alter column quoted_price drop not null;
alter table public.influencer_followups alter column contacted_at drop not null;
alter table public.influencer_followups
  add constraint influencer_followups_owner_required
  check (influencer_id is not null or creator_profile_id is not null);
alter table public.influencers
  add column founder_confirmed_by uuid references public.employee_users(id);
create index influencer_followups_creator_profile_history_idx
  on public.influencer_followups (creator_profile_id, created_at desc, id);

-- Use a stable legacy creator identity per normalized username, preferring the
-- newest profile values. Existing relationship and profile details are kept in
-- legacy_profile_data for audit/recovery; every legacy row becomes its own work.
with ranked as (
  select i.*, lower(btrim(i.instagram_username)) as normalized_username,
    row_number() over (partition by lower(btrim(i.instagram_username)) order by i.created_at desc, i.id desc) as rn
  from public.influencers i
)
insert into public.creator_profiles (
  name, instagram_profile_url, instagram_username, contact_number, email,
  manager_contact_number, manager_email, city, content_categories, content_language,
  assigned_team_member_id, followers_count, highest_reel_views, audience_location,
  previously_worked, total_amount_spent, ads_running_currently,
  creator_team, relationship_status, legacy_profile_data, created_at, updated_at
)
select name, instagram_profile_url, normalized_username, contact_number, email,
  manager_contact_number, manager_email, city, content_categories, content_language,
  assigned_team_member_id, coalesce(followers_count, 0), highest_reel_views, audience_location,
  coalesce(previously_worked, false), total_amount_spent, ads_running_currently,
  coalesce(creator_team, 'SOCIAL'), 'previously_worked',
  to_jsonb(ranked), created_at, now()
from ranked where rn = 1
on conflict (lower(btrim(instagram_username))) do nothing;

insert into public.creator_works (
  creator_profile_id, title, work_status, founder_decision, founder_decision_by,
  founder_decision_at, founder_rejection_reason, legacy_influencer_id, work_data, created_at, updated_at
)
select p.id,
  coalesce(nullif(btrim(i.name), ''), 'Creator') || ' - ' || to_char(i.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY'),
  case when i.quotation_status = 'declined' then 'rejected'
       when coalesce(i.payment_invoice_path, '') <> '' then 'payment_complete'
       when i.execution_saved_at is not null then 'execution_complete'
       when coalesce(i.negotiation_completed, false) then 'negotiation_complete'
       when coalesce(i.approach_completed, false) then 'approach_complete'
       else 'not_started' end,
  case when i.quotation_status = 'declined' then 'rejected'
       when coalesce(i.negotiation_decision, '') = 'awaiting_founder_confirmation'
         or (i.negotiation_decision = 'above_closing_rate' and i.negotiation_next_action = 'send_request_to_anshul') then 'pending'
       when coalesce(i.negotiation_decision, '') = 'founder_confirmed' then 'approved'
       else null end,
  case when i.quotation_status = 'declined' then i.rejected_by else i.founder_confirmed_by end,
  coalesce(i.rejected_at, i.founder_confirmed_at),
  i.rejection_reason,
  i.id,
  to_jsonb(i), i.created_at, now()
from public.influencers i
join public.creator_profiles p on lower(btrim(p.instagram_username)) = lower(btrim(i.instagram_username))
on conflict (legacy_influencer_id) do nothing;

update public.influencer_followups f
set creator_profile_id = p.id
from public.influencers i
join public.creator_profiles p on lower(btrim(p.instagram_username)) = lower(btrim(i.instagram_username))
where f.influencer_id = i.id and f.creator_profile_id is null;

-- Create the compatibility campaign row and its linked work atomically. The
-- app will continue addressing workflow stages by legacy_influencer_id until
-- those stage writers are migrated to creator_works directly.
create function public.create_creator_work(p_creator_profile_id uuid, p_title text, p_brief text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  profile_row public.creator_profiles%rowtype;
  legacy_result jsonb;
  legacy_profile jsonb;
  saved_work public.creator_works%rowtype;
begin
  select * into profile_row from public.creator_profiles where id = p_creator_profile_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Creator not found'; end if;
  if p_title is null or length(btrim(p_title)) = 0 or length(btrim(p_title)) > 160 then
    raise exception using errcode = '23514', message = 'Invalid work title';
  end if;
  if p_brief is not null and length(p_brief) > 4000 then
    raise exception using errcode = '23514', message = 'Work brief is too long';
  end if;

  legacy_result := public.create_influencer_with_followup(pg_catalog.to_jsonb(profile_row), null);
  legacy_profile := legacy_result->'profile';
  insert into public.creator_works (
    creator_profile_id, title, work_brief, work_status, legacy_influencer_id, work_data
  ) values (
    profile_row.id, btrim(p_title), nullif(btrim(p_brief), ''), 'not_started', (legacy_profile->>'id')::uuid, legacy_profile
  ) returning * into saved_work;
  update public.creator_profiles set relationship_status = 'currently_working', updated_at = now()
    where id = profile_row.id;
  return pg_catalog.to_jsonb(saved_work);
end;
$$;

-- Compatibility bridge for the existing workflow API. Workflow forms still
-- write legacy campaign rows, and this trigger keeps the linked work record's
-- full payload, stage summary, and Founder decision current.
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
        else w.founder_decision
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

create trigger influencers_sync_creator_work
after update on public.influencers
for each row execute function public.sync_creator_work_from_legacy_influencer();

revoke all on function public.sync_creator_work_from_legacy_influencer() from public, anon, authenticated;

alter table public.creator_profiles enable row level security;
alter table public.creator_works enable row level security;
revoke all on public.creator_profiles, public.creator_works from public, anon, authenticated;
revoke all on public.influencer_followups from public, anon, authenticated;
grant select, insert, update on public.creator_profiles, public.creator_works to service_role;
grant select, insert, update, delete on public.influencer_followups to service_role;
revoke all on function public.create_creator_work(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_creator_work(uuid, text, text) to service_role;

commit;
