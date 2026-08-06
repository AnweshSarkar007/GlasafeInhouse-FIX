drop function if exists public.delete_repeat_customer_case(text, uuid, text);

-- Clear a saved Repeat Customers outcome (admin-gated at the route layer with
-- requireAdminRemarkDeleteAccess, mirroring delete_abc_workspace_case.sql).
-- The case must still be assigned to the calling agent, exactly like ABC.
--
-- HAZARD: run this file manually in the Supabase SQL editor.
create or replace function public.delete_repeat_customer_case(
  p_order_id_clean text,
  p_agent_user_id uuid,
  p_agent_name text
)
returns jsonb
language plpgsql
as $$
declare
  v_order public.master_orders%rowtype;
  v_now timestamptz := now();
begin
  select *
  into v_order
  from public.master_orders
  where order_id_clean = p_order_id_clean
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if v_order.repeat_customer_assigned_to_user_id is null then
    raise exception 'Assign this ticket to yourself before saving.';
  end if;

  if p_agent_user_id is null or v_order.repeat_customer_assigned_to_user_id <> p_agent_user_id then
    raise exception 'This ticket is assigned to another agent.';
  end if;

  insert into public.order_logs (
    order_id_clean,
    action_section,
    field_name,
    old_value,
    new_value,
    agent_name,
    action_id,
    created_at,
    agent_user_id,
    queue_type,
    status_at_action,
    awb_at_action
  )
  values (
    p_order_id_clean,
    'REPEAT_CUSTOMERS',
    'DELETE_OUTCOME',
    coalesce(v_order.repeat_customer_remark, ''),
    '',
    p_agent_name,
    gen_random_uuid(),
    v_now,
    p_agent_user_id,
    'REPEAT_CUSTOMERS',
    v_order.current_status,
    v_order.awb
  );

  update public.master_orders
  set
    repeat_customer_remark = null,
    repeat_customer_order_status = null,
    repeat_customer_reason = null,
    repeat_customer_notes = null,
    repeat_customer_by = null,
    repeat_customer_by_user_id = null,
    repeat_customer_at = null,
    repeat_customer_assigned_to_user_id = null,
    repeat_customer_assigned_to_name = null,
    repeat_customer_assigned_view = null,
    repeat_customer_assigned_at = null
  where order_id_clean = p_order_id_clean;

  return jsonb_build_object(
    'order_id_clean', p_order_id_clean,
    'deleted', true,
    'deleted_by', p_agent_name,
    'deleted_at', v_now
  );
end;
$$;

notify pgrst, 'reload schema';
