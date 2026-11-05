-- Apply manually in the Supabase SQL editor before deploying the relationship
-- status UI. Existing creator campaigns start as previously worked; new rows
-- receive the same safe default until staff mark a relationship active.
begin;

alter table public.influencers
  add column relationship_status text not null default 'previously_worked'
  check (relationship_status in ('currently_working', 'previously_worked'));

update public.influencers
set relationship_status = 'previously_worked';

commit;
