-- Index the work assignment and audit actor foreign keys.
-- Apply after creator_work_assignment_history.sql.
begin;

create index if not exists creator_works_assigned_team_member_idx
  on public.creator_works (assigned_team_member_id);
create index if not exists creator_work_assignment_history_assignee_idx
  on public.creator_work_assignment_history (assigned_team_member_id);
create index if not exists creator_work_assignment_history_actor_idx
  on public.creator_work_assignment_history (assigned_by);

commit;
