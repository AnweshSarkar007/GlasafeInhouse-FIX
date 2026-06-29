drop function if exists public.save_cs_workspace_case(
  text, uuid, text, uuid, text, text, text, text, numeric, text, numeric, text, text, numeric, text, text
);

create or replace function public.save_cs_workspace_case(
  p_order_id_clean text,
  p_action_id uuid,
  p_agent_name text,
  p_agent_user_id uuid,
  p_agent_role text default null,
  p_action_type text default null,
  p_lead_replacement_order_id text default null,
  p_lead_replacement_notes text default null,
  p_warehouse_debit_note_amount numeric default null,
  p_warehouse_debit_note_notes text default null,
  p_store_credit_issued_amount numeric default null,
  p_store_credit_issued_notes text default null,
  p_store_credit_issued_approved_by text default null,
  p_refund_issued_amount numeric default null,
  p_refund_issued_notes text default null,
  p_refund_issued_approved_by text default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_order public.master_orders%rowtype;
  v_now timestamptz := now();
  v_action text := upper(trim(coalesce(p_action_type, '')));
  v_count integer := 0;
  v_lead_order_id text := nullif(trim(coalesce(p_lead_replacement_order_id, '')), '');
  v_lead_notes text := nullif(trim(coalesce(p_lead_replacement_notes, '')), '');
  v_wdn_amount numeric(14,2) := p_warehouse_debit_note_amount;
  v_wdn_notes text := nullif(trim(coalesce(p_warehouse_debit_note_notes, '')), '');
  v_sc_amount numeric(14,2) := p_store_credit_issued_amount;
  v_sc_notes text := nullif(trim(coalesce(p_store_credit_issued_notes, '')), '');
  v_sc_approved_by text := nullif(trim(coalesce(p_store_credit_issued_approved_by, '')), '');
  v_rf_amount numeric(14,2) := p_refund_issued_amount;
  v_rf_notes text := nullif(trim(coalesce(p_refund_issued_notes, '')), '');
  v_rf_approved_by text := nullif(trim(coalesce(p_refund_issued_approved_by, '')), '');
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

  if v_order.cs_assigned_to_user_id is null then
    raise exception 'Assign this ticket to yourself before saving.' using errcode = 'P0001';
  end if;

  if p_agent_user_id is null or v_order.cs_assigned_to_user_id <> p_agent_user_id then
    raise exception 'This ticket is assigned to another agent.' using errcode = 'P0001';
  end if;

  if v_action = 'LEAD_REPLACEMENT' then
    if v_lead_order_id is null then
      raise exception 'Lead replacement order ID is required' using errcode = 'P0001';
    end if;
    if v_order.cs_lead_replacement_order_id is distinct from v_lead_order_id then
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
        'CS_WORKSPACE',
        'cs_lead_replacement_order_id',
        coalesce(v_order.cs_lead_replacement_order_id, ''),
        v_lead_order_id,
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_lead_replacement_notes is distinct from v_lead_notes then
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
        'CS_WORKSPACE',
        'cs_lead_replacement_notes',
        coalesce(v_order.cs_lead_replacement_notes, ''),
        coalesce(v_lead_notes, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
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
      cs_lead_replacement_by = p_agent_name,
      cs_lead_replacement_by_user_id = p_agent_user_id,
      cs_lead_replacement_at = v_now,
      cs_lead_replacement_order_id = v_lead_order_id,
      cs_lead_replacement_notes = v_lead_notes,
      cs_assigned_to_user_id = null,
      cs_assigned_to_name = null,
      cs_assigned_at = null
    where order_id_clean = p_order_id_clean;

  elsif v_action = 'WAREHOUSE_DEBIT_NOTE_RAISED' then
    if v_wdn_amount is null or v_wdn_amount <= 0 then
      raise exception 'Warehouse debit note amount is required' using errcode = 'P0001';
    end if;
    if v_order.cs_warehouse_debit_note_amount is distinct from v_wdn_amount then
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
        'CS_WORKSPACE',
        'cs_warehouse_debit_note_amount',
        coalesce(v_order.cs_warehouse_debit_note_amount::text, ''),
        coalesce(v_wdn_amount::text, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_warehouse_debit_note_notes is distinct from v_wdn_notes then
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
        'CS_WORKSPACE',
        'cs_warehouse_debit_note_notes',
        coalesce(v_order.cs_warehouse_debit_note_notes, ''),
        coalesce(v_wdn_notes, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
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
      cs_warehouse_debit_note_by = p_agent_name,
      cs_warehouse_debit_note_by_user_id = p_agent_user_id,
      cs_warehouse_debit_note_at = v_now,
      cs_warehouse_debit_note_amount = v_wdn_amount,
      cs_warehouse_debit_note_notes = v_wdn_notes,
      cs_assigned_to_user_id = null,
      cs_assigned_to_name = null,
      cs_assigned_at = null
    where order_id_clean = p_order_id_clean;

  elsif v_action = 'STORE_CREDIT_ISSUED' then
    if v_sc_amount is null or v_sc_amount <= 0 then
      raise exception 'Store credit amount is required' using errcode = 'P0001';
    end if;
    if v_sc_approved_by is null then
      raise exception 'Approved by is required' using errcode = 'P0001';
    end if;
    if v_order.cs_store_credit_issued_amount is distinct from v_sc_amount then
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
        'CS_WORKSPACE',
        'cs_store_credit_issued_amount',
        coalesce(v_order.cs_store_credit_issued_amount::text, ''),
        coalesce(v_sc_amount::text, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_store_credit_issued_notes is distinct from v_sc_notes then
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
        'CS_WORKSPACE',
        'cs_store_credit_issued_notes',
        coalesce(v_order.cs_store_credit_issued_notes, ''),
        coalesce(v_sc_notes, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_store_credit_issued_approved_by is distinct from v_sc_approved_by then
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
        'CS_WORKSPACE',
        'cs_store_credit_issued_approved_by',
        coalesce(v_order.cs_store_credit_issued_approved_by, ''),
        coalesce(v_sc_approved_by, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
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
      cs_store_credit_issued_by = p_agent_name,
      cs_store_credit_issued_by_user_id = p_agent_user_id,
      cs_store_credit_issued_at = v_now,
      cs_store_credit_issued_amount = v_sc_amount,
      cs_store_credit_issued_notes = v_sc_notes,
      cs_store_credit_issued_approved_by = v_sc_approved_by,
      cs_assigned_to_user_id = null,
      cs_assigned_to_name = null,
      cs_assigned_at = null
    where order_id_clean = p_order_id_clean;

  elsif v_action = 'REFUND_ISSUED' then
    if v_rf_amount is null or v_rf_amount <= 0 then
      raise exception 'Refund amount is required' using errcode = 'P0001';
    end if;
    if v_rf_approved_by is null then
      raise exception 'Approved by is required' using errcode = 'P0001';
    end if;
    if v_order.cs_refund_issued_amount is distinct from v_rf_amount then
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
        'CS_WORKSPACE',
        'cs_refund_issued_amount',
        coalesce(v_order.cs_refund_issued_amount::text, ''),
        coalesce(v_rf_amount::text, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_refund_issued_notes is distinct from v_rf_notes then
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
        'CS_WORKSPACE',
        'cs_refund_issued_notes',
        coalesce(v_order.cs_refund_issued_notes, ''),
        coalesce(v_rf_notes, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
        v_order.current_status,
        v_order.awb
      );
      v_count := v_count + 1;
    end if;
    if v_order.cs_refund_issued_approved_by is distinct from v_rf_approved_by then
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
        'CS_WORKSPACE',
        'cs_refund_issued_approved_by',
        coalesce(v_order.cs_refund_issued_approved_by, ''),
        coalesce(v_rf_approved_by, ''),
        p_agent_name,
        p_action_id,
        v_now,
        p_agent_user_id,
        p_agent_role,
        v_action,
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
      cs_refund_issued_by = p_agent_name,
      cs_refund_issued_by_user_id = p_agent_user_id,
      cs_refund_issued_at = v_now,
      cs_refund_issued_amount = v_rf_amount,
      cs_refund_issued_notes = v_rf_notes,
      cs_refund_issued_approved_by = v_rf_approved_by,
      cs_assigned_to_user_id = null,
      cs_assigned_to_name = null,
      cs_assigned_at = null
    where order_id_clean = p_order_id_clean;

  else
    raise exception 'Valid CS action is required' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'action_id', p_action_id,
    'logs_inserted', v_count,
    'action_type', v_action
  );
end;
$$;

notify pgrst, 'reload schema';
