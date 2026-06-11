-- Transactional workspace Save.
--
-- Inserts every order_logs row AND applies the master_orders update inside a
-- single transaction. Either everything commits or nothing does, so we can
-- never again end up with master_orders updated but order_logs empty.
--
-- p_log_rows     : jsonb array of { action_section, field_name, old_value, new_value }
-- p_master_update: jsonb object whose keys are whitelisted master_orders columns.
--                  *_updated_at keys are markers only; the function always stamps now().
--
-- Field values are assigned onto a master_orders%rowtype variable, so PL/pgSQL
-- performs the correct text -> column-type coercion (date / timestamp / text)
-- automatically and we never need to hard-code column types here.

create or replace function public.save_workspace_case(
  p_order_id_clean text,
  p_action_id uuid,
  p_agent_name text,
  p_log_rows jsonb,
  p_master_update jsonb,
  p_agent_user_id uuid default null,
  p_agent_role text default null,
  p_queue_type text default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_order public.master_orders%rowtype;
  v_now timestamptz := now();
  v_log jsonb;
  v_count integer := 0;
  v_status_snapshot text;
  v_awb_snapshot text;
begin
  if p_log_rows is null or jsonb_array_length(p_log_rows) = 0 then
    raise exception 'No changes detected' using errcode = 'P0001';
  end if;

  select *
  into v_order
  from public.master_orders
  where order_id_clean = p_order_id_clean
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id_clean using errcode = 'P0002';
  end if;

  if v_order.assigned_to_user_id is null then
    raise exception 'Assign this ticket to yourself before saving.' using errcode = 'P0001';
  end if;

  if p_agent_user_id is null or v_order.assigned_to_user_id <> p_agent_user_id then
    raise exception 'This ticket is assigned to another agent.' using errcode = 'P0001';
  end if;

  -- Action-time snapshots are derived from the master row as it stands BEFORE
  -- this save's update is applied, never from the browser.
  v_status_snapshot := v_order.current_status;
  v_awb_snapshot := v_order.awb;

  -- 1. Insert logs first (same transaction as the master update below).
  for v_log in select value from jsonb_array_elements(p_log_rows)
  loop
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
      v_log->>'action_section',
      v_log->>'field_name',
      v_log->>'old_value',
      v_log->>'new_value',
      p_agent_name,
      p_action_id,
      v_now,
      p_agent_user_id,
      p_agent_role,
      nullif(p_queue_type, ''),
      v_status_snapshot,
      v_awb_snapshot
    );
    v_count := v_count + 1;
  end loop;

  -- 2. Apply whitelisted master changes onto the row (auto type coercion).
  if p_master_update ? 'cs_agent'    then v_order.cs_agent    := nullif(p_master_update->>'cs_agent', ''); end if;
  if p_master_update ? 'cs_remarks'  then v_order.cs_remarks  := nullif(p_master_update->>'cs_remarks', ''); end if;
  if p_master_update ? 'cs_notes'    then v_order.cs_notes    := nullif(p_master_update->>'cs_notes', ''); end if;
  if p_master_update ? 'cs_updated_at' then v_order.cs_updated_at := v_now; end if;

  if p_master_update ? 'ops_agent'   then v_order.ops_agent   := nullif(p_master_update->>'ops_agent', ''); end if;
  if p_master_update ? 'ops_remarks' then v_order.ops_remarks := nullif(p_master_update->>'ops_remarks', ''); end if;
  if p_master_update ? 'ops_notes'   then v_order.ops_notes   := nullif(p_master_update->>'ops_notes', ''); end if;
  if p_master_update ? 'ops_updated_at' then v_order.ops_updated_at := v_now; end if;

  if p_master_update ? 'rto_redispatch_date'      then v_order.rto_redispatch_date      := nullif(p_master_update->>'rto_redispatch_date', ''); end if;
  if p_master_update ? 'rto_manual_dispatch_date' then v_order.rto_manual_dispatch_date := nullif(p_master_update->>'rto_manual_dispatch_date', ''); end if;
  if p_master_update ? 'rto_courier_partner'      then v_order.rto_courier_partner      := nullif(p_master_update->>'rto_courier_partner', ''); end if;
  if p_master_update ? 'rto_awb'                  then v_order.rto_awb                  := nullif(p_master_update->>'rto_awb', ''); end if;
  if p_master_update ? 'rto_updated_at'           then v_order.rto_updated_at           := v_now; end if;
  if p_master_update ? 'assigned_to_user_id'      then v_order.assigned_to_user_id      := nullif(p_master_update->>'assigned_to_user_id', '')::uuid; end if;
  if p_master_update ? 'assigned_to_name'         then v_order.assigned_to_name         := nullif(p_master_update->>'assigned_to_name', ''); end if;

  v_order.last_action_by := coalesce(nullif(p_agent_name, ''), v_order.last_action_by);
  v_order.last_action_at := v_now;
  v_order.updated_at := v_now;

  update public.master_orders set
    cs_agent                 = v_order.cs_agent,
    cs_remarks               = v_order.cs_remarks,
    cs_notes                 = v_order.cs_notes,
    cs_updated_at            = v_order.cs_updated_at,
    ops_agent                = v_order.ops_agent,
    ops_remarks              = v_order.ops_remarks,
    ops_notes                = v_order.ops_notes,
    ops_updated_at           = v_order.ops_updated_at,
    rto_redispatch_date      = v_order.rto_redispatch_date,
    rto_manual_dispatch_date = v_order.rto_manual_dispatch_date,
    rto_courier_partner      = v_order.rto_courier_partner,
    rto_awb                  = v_order.rto_awb,
    rto_updated_at           = v_order.rto_updated_at,
    assigned_to_user_id      = v_order.assigned_to_user_id,
    assigned_to_name         = v_order.assigned_to_name,
    last_action_by           = v_order.last_action_by,
    last_action_at           = v_order.last_action_at,
    updated_at               = v_order.updated_at
  where order_id_clean = p_order_id_clean;

  return jsonb_build_object('logs_inserted', v_count, 'action_id', p_action_id);
end;
$$;

notify pgrst, 'reload schema';
