create or replace function public.record_manual_rto_transition(
  p_order_id_clean text,
  p_action_id uuid,
  p_employee_name text,
  p_employee_role text
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_order public.master_orders%rowtype;
  v_latest_decision text := '';
  v_transition_code text;
  v_inserted_count integer := 0;
  v_tags text[];
begin
  select *
  into v_order
  from public.master_orders
  where order_id_clean = p_order_id_clean;

  if not found then
    raise exception 'Order % not found', p_order_id_clean;
  end if;

  v_latest_decision :=
    case
      when nullif(trim(coalesce(v_order.cs_remarks, '')), '') is not null
       and nullif(trim(coalesce(v_order.ops_remarks, '')), '') is not null then
        case
          when v_order.ops_updated_at is not null
           and (v_order.cs_updated_at is null or v_order.ops_updated_at >= v_order.cs_updated_at)
            then upper(trim(v_order.ops_remarks))
          else upper(trim(v_order.cs_remarks))
        end
      when nullif(trim(coalesce(v_order.ops_remarks, '')), '') is not null then upper(trim(v_order.ops_remarks))
      when nullif(trim(coalesce(v_order.cs_remarks, '')), '') is not null then upper(trim(v_order.cs_remarks))
      else ''
    end;

  if v_latest_decision = 'NEW ORDER CREATED' then
    v_transition_code := 'RTO_TO_NEW_ORDER_CREATED';
  elsif v_latest_decision = 'MANUALLY DISPATCHED'
    and nullif(trim(coalesce(v_order.rto_awb, '')), '') is not null then
    v_transition_code := 'RTO_TO_MANUAL_DISPATCH';
  else
    return jsonb_build_object('inserted', 0, 'transition_code', null);
  end if;

  insert into public.order_journey_logs (
    order_id_clean,
    event_date,
    event_type,
    previous_event_type,
    transition_code,
    transition_source,
    transition_at,
    warning_reason,
    source_action_id
  )
  select
    p_order_id_clean,
    (now() at time zone 'Asia/Kolkata')::date,
    'RTO',
    'RTO',
    v_transition_code,
    'MANUAL_WORKSPACE',
    now(),
    case
      when v_transition_code = 'RTO_TO_NEW_ORDER_CREATED' then 'RTO marked as new order created by workspace action'
      when v_transition_code = 'RTO_TO_MANUAL_DISPATCH' then 'RTO marked as manually dispatched with AWB by workspace action'
      else null
    end,
    p_action_id
  where not exists (
    select 1
    from public.order_journey_logs existing
    where existing.order_id_clean = p_order_id_clean
      and existing.transition_code = v_transition_code
      and existing.source_action_id = p_action_id
  );

  get diagnostics v_inserted_count = row_count;

  select coalesce(array_agg(distinct transition_code order by transition_code), '{}'::text[])
  into v_tags
  from public.order_journey_logs
  where order_id_clean = p_order_id_clean
    and transition_code is not null;

  update public.master_orders
  set transition_tags = v_tags,
      updated_at = now()
  where order_id_clean = p_order_id_clean;

  return jsonb_build_object('inserted', v_inserted_count, 'transition_code', v_transition_code);
end;
$$;

notify pgrst, 'reload schema';
