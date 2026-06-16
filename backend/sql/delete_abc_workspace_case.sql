drop function if exists public.delete_abc_workspace_case(bigint, uuid, text);

create or replace function public.delete_abc_workspace_case(
  p_abc_lead_id bigint,
  p_agent_user_id uuid,
  p_agent_name text
)
returns jsonb
language plpgsql
as $$
declare
  v_lead public.abc_leads%rowtype;
  v_now timestamptz := now();
begin
  select * into v_lead
  from public.abc_leads
  where id = p_abc_lead_id
  for update;

  if not found then
    raise exception 'ABC lead not found';
  end if;

  if v_lead.assigned_to_user_id is null then
    raise exception 'Assign this ticket to yourself before saving.';
  end if;

  if p_agent_user_id is null or v_lead.assigned_to_user_id <> p_agent_user_id then
    raise exception 'This ticket is assigned to another agent.';
  end if;

  update public.abc_leads
  set
    remark = null,
    notes = null,
    draft_order_id = null,
    called_by_name = null,
    called_by_user_id = null,
    called_at = null,
    assigned_to_user_id = null,
    assigned_to_name = null,
    assigned_view = null,
    assigned_at = null,
    updated_at = v_now
  where id = p_abc_lead_id;

  delete from public.abc_converted_orders
  where abc_lead_id = p_abc_lead_id;

  return jsonb_build_object(
    'lead_id', p_abc_lead_id,
    'deleted', true,
    'deleted_by', p_agent_name,
    'deleted_at', v_now
  );
end;
$$;
