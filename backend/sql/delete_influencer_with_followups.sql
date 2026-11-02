-- Apply manually after create_influencer_tables.sql.
-- Deletes one creator and all of its append-only follow-up history atomically.

create or replace function public.delete_influencer_with_followups(
  p_influencer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_id uuid;
  deleted_followups integer;
begin
  delete from public.influencer_followups
  where influencer_id = p_influencer_id;
  get diagnostics deleted_followups = row_count;

  delete from public.influencers
  where id = p_influencer_id
  returning id into deleted_id;

  if deleted_id is null then
    raise exception 'Creator not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', deleted_id,
    'followups_deleted', deleted_followups
  );
end;
$$;

revoke all on function public.delete_influencer_with_followups(uuid) from public, anon, authenticated, service_role;
grant execute on function public.delete_influencer_with_followups(uuid) to service_role;
