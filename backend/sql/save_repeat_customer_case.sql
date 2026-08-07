drop function if exists public.save_repeat_customer_case(
  text, text, uuid, text, text, text, text, text, uuid
);

-- Save a Repeat Customers call outcome. Mirrors save_cs_workspace_case.sql:
-- locks the master_orders row, enforces claim-before-save ownership at the DB
-- level, validates the branch (RECEIVED -> order status + reason required;
-- NOT_RECEIVED / HOLD -> call notes required), writes per-field audit rows to
-- order_logs, then auto-releases the assignment.
--
-- HAZARD: run this file manually in the Supabase SQL editor.
create or replace function public.save_repeat_customer_case(
  p_order_id_clean text,
  p_agent_name text,
  p_agent_user_id uuid,
  p_agent_role text default null,
  p_remark text default null,
  p_order_status text default null,
  p_reason text default null,
  p_notes text default null,
  p_action_id uuid default null
)
returns jsonb
language plpgsql
as $$
declare
  v_order public.master_orders%rowtype;
  v_now timestamptz := now();
  v_remark text := upper(trim(coalesce(p_remark, '')));
  v_order_status text := upper(trim(coalesce(p_order_status, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_action_id uuid := coalesce(p_action_id, gen_random_uuid());
  v_count integer := 0;
begin
  if nullif(trim(coalesce(p_order_id_clean, '')), '') is null then
    raise exception 'Order ID is required' using errcode = 'P0001';
  end if;

  if nullif(trim(coalesce(p_agent_name, '')), '') is null then
    raise exception 'Agent name is required' using errcode = 'P0001';
  end if;

  select *
  into v_order
  from public.master_orders
  where order_id_clean = p_order_id_clean
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id_clean using errcode = 'P0002';
  end if;

  -- Claim-before-save ownership gate (same as ABC / CS).
  if v_order.repeat_customer_assigned_to_user_id is null then
    raise exception 'Assign this ticket to yourself before saving.' using errcode = 'P0001';
  end if;

  if p_agent_user_id is null or v_order.repeat_customer_assigned_to_user_id <> p_agent_user_id then
    raise exception 'This ticket is assigned to another agent.' using errcode = 'P0001';
  end if;

  -- Branch validation
  if v_remark not in ('RECEIVED', 'NOT_RECEIVED', 'HOLD') then
    raise exception 'Call outcome is required (RECEIVED, NOT_RECEIVED, or HOLD)' using errcode = 'P0001';
  end if;

  if v_remark = 'RECEIVED' then
    if v_order_status not in ('ORDER_PLACED', 'ORDER_NOT_PLACED') then
      raise exception 'Re-order status is required when the call was received (ORDER_PLACED or ORDER_NOT_PLACED)' using errcode = 'P0001';
    end if;
    if v_reason is null then
      raise exception 'Reason is required when the call was received' using errcode = 'P0001';
    end if;
  else
    if v_notes is null then
      raise exception 'Call notes are required when the call was not received or is on hold' using errcode = 'P0001';
    end if;
  end if;

  -- Audit each changed field
  if v_order.repeat_customer_remark is distinct from v_remark then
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
      agent_role,
      queue_type,
      status_at_action,
      awb_at_action
    )
    values (
      p_order_id_clean,
      'REPEAT_CUSTOMERS',
      'repeat_customer_remark',
      coalesce(v_order.repeat_customer_remark, ''),
      v_remark,
      p_agent_name,
      v_action_id,
      v_now,
      p_agent_user_id,
      p_agent_role,
      v_remark,
      v_order.current_status,
      v_order.awb
    );
    v_count := v_count + 1;
  end if;

  if v_order.repeat_customer_order_status is distinct from nullif(v_order_status, '') then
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
      agent_role,
      queue_type,
      status_at_action,
      awb_at_action
    )
    values (
      p_order_id_clean,
      'REPEAT_CUSTOMERS',
      'repeat_customer_order_status',
      coalesce(v_order.repeat_customer_order_status, ''),
      coalesce(nullif(v_order_status, ''), ''),
      p_agent_name,
      v_action_id,
      v_now,
      p_agent_user_id,
      p_agent_role,
      v_remark,
      v_order.current_status,
      v_order.awb
    );
    v_count := v_count + 1;
  end if;

  if v_order.repeat_customer_reason is distinct from v_reason then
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
      agent_role,
      queue_type,
      status_at_action,
      awb_at_action
    )
    values (
      p_order_id_clean,
      'REPEAT_CUSTOMERS',
      'repeat_customer_reason',
      coalesce(v_order.repeat_customer_reason, ''),
      coalesce(v_reason, ''),
      p_agent_name,
      v_action_id,
      v_now,
      p_agent_user_id,
      p_agent_role,
      v_remark,
      v_order.current_status,
      v_order.awb
    );
    v_count := v_count + 1;
  end if;

  if v_order.repeat_customer_notes is distinct from v_notes then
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
      agent_role,
      queue_type,
      status_at_action,
      awb_at_action
    )
    values (
      p_order_id_clean,
      'REPEAT_CUSTOMERS',
      'repeat_customer_notes',
      coalesce(v_order.repeat_customer_notes, ''),
      coalesce(v_notes, ''),
      p_agent_name,
      v_action_id,
      v_now,
      p_agent_user_id,
      p_agent_role,
      v_remark,
      v_order.current_status,
      v_order.awb
    );
    v_count := v_count + 1;
  end if;

  if v_count = 0 then
    raise exception 'No changes detected' using errcode = 'P0001';
  end if;

  update public.master_orders
  set
    repeat_customer_remark = v_remark,
    repeat_customer_order_status = case when v_remark = 'RECEIVED' then v_order_status else null end,
    repeat_customer_reason = case when v_remark = 'RECEIVED' then v_reason else null end,
    repeat_customer_notes = case when v_remark in ('NOT_RECEIVED', 'HOLD') then v_notes else null end,
    repeat_customer_by = p_agent_name,
    repeat_customer_by_user_id = p_agent_user_id,
    repeat_customer_at = v_now,
    repeat_customer_assigned_to_user_id = null,
    repeat_customer_assigned_to_name = null,
    repeat_customer_assigned_view = null,
    repeat_customer_assigned_at = null
  where order_id_clean = p_order_id_clean;

  return jsonb_build_object(
    'order_id_clean', p_order_id_clean,
    'action_id', v_action_id,
    'logs_inserted', v_count,
    'saved_at', v_now
  );
end;
$$;

notify pgrst, 'reload schema';
