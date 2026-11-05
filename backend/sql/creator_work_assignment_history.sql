-- Per-work ownership with an auditable assignment timeline.
-- Apply manually after creator_profiles_and_works.sql.
begin;

alter table public.creator_works
  add column if not exists assigned_team_member_id uuid references public.employee_users(id);

create table if not exists public.creator_work_assignment_history (
  id uuid primary key default gen_random_uuid(),
  creator_work_id uuid not null references public.creator_works(id) on delete cascade,
  assigned_team_member_id uuid references public.employee_users(id),
  assigned_by uuid references public.employee_users(id),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint creator_work_assignment_history_period_check check (ended_at is null or ended_at >= assigned_at)
);

create index if not exists creator_work_assignment_history_work_idx
  on public.creator_work_assignment_history (creator_work_id, assigned_at, id);
create unique index if not exists creator_work_assignment_history_current_idx
  on public.creator_work_assignment_history (creator_work_id)
  where ended_at is null;

alter table public.creator_work_assignment_history enable row level security;
revoke all on public.creator_work_assignment_history from public, anon, authenticated;
grant select, insert, update on public.creator_work_assignment_history to service_role;
grant select, update on public.creator_works to service_role;

-- Preserve the present creator handler as each existing work's starting
-- assignee. Creator profile edits after this migration do not change the work.
update public.creator_works w
set assigned_team_member_id = p.assigned_team_member_id
from public.creator_profiles p
where p.id = w.creator_profile_id
  and not exists (
    select 1 from public.creator_work_assignment_history h where h.creator_work_id = w.id
  );

insert into public.creator_work_assignment_history (
  creator_work_id, assigned_team_member_id, assigned_by, assigned_at
)
select w.id, w.assigned_team_member_id, null, w.created_at
from public.creator_works w
where not exists (
  select 1 from public.creator_work_assignment_history h where h.creator_work_id = w.id
);

drop function if exists public.create_creator_work(uuid, text, text);

create function public.create_creator_work(
  p_creator_profile_id uuid,
  p_title text,
  p_brief text default null,
  p_created_by uuid default null
)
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
    creator_profile_id, title, work_brief, work_status, legacy_influencer_id,
    work_data, assigned_team_member_id
  ) values (
    profile_row.id, btrim(p_title), nullif(btrim(p_brief), ''), 'not_started',
    (legacy_profile->>'id')::uuid, legacy_profile, profile_row.assigned_team_member_id
  ) returning * into saved_work;
  insert into public.creator_work_assignment_history (
    creator_work_id, assigned_team_member_id, assigned_by, assigned_at
  ) values (
    saved_work.id, saved_work.assigned_team_member_id, p_created_by, saved_work.created_at
  );
  update public.creator_profiles set relationship_status = 'currently_working', updated_at = now()
    where id = profile_row.id;
  return pg_catalog.to_jsonb(saved_work);
end;
$$;

create function public.reassign_creator_work(
  p_creator_work_id uuid,
  p_assigned_team_member_id uuid,
  p_assigned_by uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  work_row public.creator_works%rowtype;
  changed_at timestamptz := now();
begin
  select * into work_row from public.creator_works where id = p_creator_work_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Creator work not found'; end if;
  if p_assigned_team_member_id is not null and not exists (
    select 1 from public.employee_users where id = p_assigned_team_member_id and is_active = true
  ) then
    raise exception using errcode = '23514', message = 'Select an active team member';
  end if;
  if work_row.assigned_team_member_id is not distinct from p_assigned_team_member_id then
    return pg_catalog.to_jsonb(work_row);
  end if;

  update public.creator_work_assignment_history
  set ended_at = changed_at
  where creator_work_id = p_creator_work_id and ended_at is null;
  update public.creator_works
  set assigned_team_member_id = p_assigned_team_member_id, updated_at = changed_at
  where id = p_creator_work_id
  returning * into work_row;
  insert into public.creator_work_assignment_history (
    creator_work_id, assigned_team_member_id, assigned_by, assigned_at
  ) values (p_creator_work_id, p_assigned_team_member_id, p_assigned_by, changed_at);
  return pg_catalog.to_jsonb(work_row);
end;
$$;

revoke all on function public.create_creator_work(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_creator_work(uuid, text, text, uuid) to service_role;
revoke all on function public.reassign_creator_work(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reassign_creator_work(uuid, uuid, uuid) to service_role;

commit;
