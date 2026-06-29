create or replace function public.delete_workspace_action(
  p_order_id_clean text,
  p_action_id uuid,
  p_deleted_by_user_id uuid,
  p_deleted_by_name text,
  p_deleted_by_role text,
  p_delete_reason text,
  p_delete_journey_log_ids bigint[] default '{}'::bigint[]
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_deleted_order_logs jsonb;
  v_deleted_journey_logs jsonb;
  v_deleted_order_log_rows integer := 0;
  v_deleted_journey_log_rows integer := 0;
  v_original_action_section text;
  v_original_agent_name text;
  v_original_created_at timestamptz;
  v_remaining_transition_tags text[];
begin
  if nullif(trim(coalesce(p_order_id_clean, '')), '') is null then
    raise exception 'Order ID is required';
  end if;

  if p_action_id is null then
    raise exception 'Action ID is required';
  end if;

  if length(trim(coalesce(p_delete_reason, ''))) < 8 then
    raise exception 'Deletion reason must be at least 8 characters';
  end if;

  select
    jsonb_agg(to_jsonb(ol) order by ol.created_at, ol.id),
    count(*)::integer,
    min(ol.action_section),
    min(ol.agent_name),
    min(ol.created_at)
  into
    v_deleted_order_logs,
    v_deleted_order_log_rows,
    v_original_action_section,
    v_original_agent_name,
    v_original_created_at
  from public.order_logs ol
  where ol.order_id_clean = p_order_id_clean
    and ol.action_id = p_action_id;

  if v_deleted_order_log_rows = 0 then
    raise exception 'No order logs found for action %', p_action_id;
  end if;

  select
    coalesce(jsonb_agg(to_jsonb(ojl) order by ojl.created_at, ojl.id), '[]'::jsonb),
    count(*)::integer
  into v_deleted_journey_logs, v_deleted_journey_log_rows
  from public.order_journey_logs ojl
  where ojl.order_id_clean = p_order_id_clean
    and (
      ojl.source_action_id = p_action_id
      or ojl.id = any(coalesce(p_delete_journey_log_ids, '{}'::bigint[]))
    );

  insert into public.deleted_journey_events (
    original_journey_log_id,
    order_id_clean,
    event_date,
    event_type,
    transition_code,
    original_payload,
    deleted_by_user_id,
    deleted_by_name,
    delete_reason
  )
  select
    ojl.id,
    ojl.order_id_clean,
    ojl.event_date::date,
    ojl.event_type,
    ojl.transition_code,
    to_jsonb(ojl),
    p_deleted_by_user_id,
    p_deleted_by_name,
    p_delete_reason
  from public.order_journey_logs ojl
  where ojl.order_id_clean = p_order_id_clean
    and ojl.id = any(coalesce(p_delete_journey_log_ids, '{}'::bigint[]))
    and ojl.source_action_id is null
  on conflict (order_id_clean, event_date, event_type, transition_code)
  do update set
    original_journey_log_id = excluded.original_journey_log_id,
    original_payload = excluded.original_payload,
    deleted_by_user_id = excluded.deleted_by_user_id,
    deleted_by_name = excluded.deleted_by_name,
    delete_reason = excluded.delete_reason,
    deleted_at = now();

  insert into public.remark_deletion_audit (
    order_id_clean,
    action_id,
    deleted_order_logs,
    deleted_journey_logs,
    deleted_by_user_id,
    deleted_by_name,
    deleted_by_role,
    delete_reason,
    original_action_section,
    original_agent_name,
    original_created_at
  )
  values (
    p_order_id_clean,
    p_action_id,
    coalesce(v_deleted_order_logs, '[]'::jsonb),
    coalesce(v_deleted_journey_logs, '[]'::jsonb),
    p_deleted_by_user_id,
    p_deleted_by_name,
    p_deleted_by_role,
    p_delete_reason,
    v_original_action_section,
    v_original_agent_name,
    v_original_created_at
  );

  delete from public.order_logs
  where order_id_clean = p_order_id_clean
    and action_id = p_action_id;

  delete from public.order_journey_logs
  where order_id_clean = p_order_id_clean
    and (
      source_action_id = p_action_id
      or id = any(coalesce(p_delete_journey_log_ids, '{}'::bigint[]))
    );

  select coalesce(array_agg(distinct transition_code order by transition_code), '{}'::text[])
  into v_remaining_transition_tags
  from public.order_journey_logs
  where order_id_clean = p_order_id_clean
    and transition_code is not null;

  update public.master_orders mo
  set
    cs_lead_replacement_by = (
      select nullif(ol.agent_name, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_lead_replacement_order_id', 'cs_lead_replacement_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_lead_replacement_by_user_id = (
      select ol.agent_user_id
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_lead_replacement_order_id', 'cs_lead_replacement_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_lead_replacement_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_lead_replacement_order_id', 'cs_lead_replacement_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_lead_replacement_order_id = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_lead_replacement_order_id'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_lead_replacement_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_lead_replacement_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_warehouse_debit_note_by = (
      select nullif(ol.agent_name, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_warehouse_debit_note_amount', 'cs_warehouse_debit_note_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_warehouse_debit_note_by_user_id = (
      select ol.agent_user_id
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_warehouse_debit_note_amount', 'cs_warehouse_debit_note_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_warehouse_debit_note_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_warehouse_debit_note_amount', 'cs_warehouse_debit_note_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_warehouse_debit_note_amount = (
      select nullif(ol.new_value, '')::numeric(14,2)
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_warehouse_debit_note_amount'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_warehouse_debit_note_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_warehouse_debit_note_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_by = (
      select nullif(ol.agent_name, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_store_credit_issued_amount', 'cs_store_credit_issued_notes', 'cs_store_credit_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_by_user_id = (
      select ol.agent_user_id
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_store_credit_issued_amount', 'cs_store_credit_issued_notes', 'cs_store_credit_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_store_credit_issued_amount', 'cs_store_credit_issued_notes', 'cs_store_credit_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_amount = (
      select nullif(ol.new_value, '')::numeric(14,2)
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_store_credit_issued_amount'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_store_credit_issued_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_store_credit_issued_approved_by = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_store_credit_issued_approved_by'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_by = (
      select nullif(ol.agent_name, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_refund_issued_amount', 'cs_refund_issued_notes', 'cs_refund_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_by_user_id = (
      select ol.agent_user_id
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_refund_issued_amount', 'cs_refund_issued_notes', 'cs_refund_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_refund_issued_amount', 'cs_refund_issued_notes', 'cs_refund_issued_approved_by')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_amount = (
      select nullif(ol.new_value, '')::numeric(14,2)
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_refund_issued_amount'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_refund_issued_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_refund_issued_approved_by = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_refund_issued_approved_by'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_agent = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_agent'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_remarks = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_remarks'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'cs_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    ops_agent = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'ops_agent'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    ops_remarks = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'ops_remarks'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    ops_notes = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'ops_notes'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    followup_date = (
      select nullif(ol.new_value, '')::date
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'followup_date'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    rto_manual_dispatch_date = (
      select nullif(ol.new_value, '')::date
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'rto_manual_dispatch_date'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    rto_courier_partner = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'rto_courier_partner'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    rto_awb = (
      select nullif(ol.new_value, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean and ol.field_name = 'rto_awb'
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    cs_updated_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('cs_agent', 'cs_remarks', 'cs_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    ops_updated_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('ops_agent', 'ops_remarks', 'ops_notes')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    rto_updated_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
        and ol.field_name in ('rto_manual_dispatch_date', 'rto_courier_partner', 'rto_awb')
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    last_action_at = (
      select ol.created_at
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    last_action_by = (
      select nullif(ol.agent_name, '')
      from public.order_logs ol
      where ol.order_id_clean = p_order_id_clean
      order by ol.created_at desc, ol.id desc
      limit 1
    ),
    transition_tags = v_remaining_transition_tags,
    updated_at = now()
  where mo.order_id_clean = p_order_id_clean;

  return jsonb_build_object(
    'deleted_order_log_rows', v_deleted_order_log_rows,
    'deleted_journey_log_rows', v_deleted_journey_log_rows,
    'remaining_transition_tags', coalesce(v_remaining_transition_tags, '{}'::text[])
  );
end;
$$;

notify pgrst, 'reload schema';
