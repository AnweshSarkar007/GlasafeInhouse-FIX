drop function if exists public.save_abc_workspace_case(bigint, text, uuid, text, text, text, jsonb);

create or replace function public.save_abc_workspace_case(
  p_abc_lead_id bigint,
  p_agent_name text,
  p_agent_user_id uuid,
  p_remark text,
  p_notes text,
  p_draft_order_id text,
  p_conversions jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
as $$
declare
  v_lead public.abc_leads%rowtype;
  v_now timestamptz := now();
  v_remark text := upper(trim(coalesce(p_remark, '')));
  v_rows_inserted integer := 0;
  v_clean_notes text := nullif(trim(coalesce(p_notes, '')), '');
  v_clean_draft_order_id text := nullif(trim(coalesce(p_draft_order_id, '')), '');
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

  if v_lead.assigned_to_user_id is null and (
     coalesce(v_lead.lead_created_at, public.parse_abc_created_at(v_lead.lead_created_at_raw)) is null
     or coalesce(v_lead.lead_created_at, public.parse_abc_created_at(v_lead.lead_created_at_raw)) >= v_now - interval '30 hours'
     or exists (
       select 1
       from public.shopify s
       where s.created_at >= coalesce(v_lead.lead_created_at, public.parse_abc_created_at(v_lead.lead_created_at_raw))
         and s.created_at <= coalesce(v_lead.lead_created_at, public.parse_abc_created_at(v_lead.lead_created_at_raw)) + interval '30 hours'
         and (
           (nullif(trim(coalesce(v_lead.email_normalized, '')), '') is not null
            and lower(trim(coalesce(s.email, ''))) = lower(trim(v_lead.email_normalized)))
           or (nullif(trim(coalesce(v_lead.phone_normalized, '')), '') is not null and exists (
             select 1
             from unnest(array[s.phone, s.billing_phone, s.shipping_phone]) as ph(value)
             where case
               when length(regexp_replace(coalesce(ph.value, ''), '[^0-9]', '', 'g')) >= 10
                 then right(regexp_replace(coalesce(ph.value, ''), '[^0-9]', '', 'g'), 10)
               else regexp_replace(coalesce(ph.value, ''), '[^0-9]', '', 'g')
             end = case
               when length(v_lead.phone_normalized) >= 10 then right(v_lead.phone_normalized, 10)
               else v_lead.phone_normalized
             end
           ))
         )
     )) then
    raise exception 'This ABC lead is outside the eligible retention window.';
  end if;

  update public.abc_leads
  set
    remark = nullif(v_remark, ''),
    notes = v_clean_notes,
    draft_order_id = v_clean_draft_order_id,
    assigned_to_user_id = null,
    assigned_to_name = null,
    assigned_view = null,
    assigned_at = null,
    called_by_name = p_agent_name,
    called_by_user_id = p_agent_user_id,
    called_at = v_now,
    updated_at = v_now
  where id = p_abc_lead_id;

  insert into public.abc_lead_actions (
    abc_lead_id,
    action_type,
    actor_user_id,
    actor_name,
    remark,
    notes,
    draft_order_id,
    metadata,
    worked_at,
    created_at
  )
  values (
    p_abc_lead_id,
    'SAVE_OUTCOME',
    p_agent_user_id,
    p_agent_name,
    nullif(v_remark, ''),
    v_clean_notes,
    v_clean_draft_order_id,
    jsonb_build_object(
      'conversion_count',
      case
        when jsonb_typeof(coalesce(p_conversions, '[]'::jsonb)) = 'array' then jsonb_array_length(coalesce(p_conversions, '[]'::jsonb))
        else 0
      end
    ),
    v_now,
    v_now
  );

  delete from public.abc_converted_orders
  where abc_lead_id = p_abc_lead_id;

  if jsonb_array_length(coalesce(p_conversions, '[]'::jsonb)) > 0 then
    with normalized_conversions as (
      select
        conv.shopify_order_id,
        regexp_replace(trim(coalesce(conv.shopify_order_id, '')), '[#[:space:]]', '', 'g') as shopify_order_id_clean,
        conv.payment_method,
        conv.order_value,
        row_number() over (
          order by
            coalesce(nullif(conv.sort_order, 0), 2147483647),
            conv.shopify_order_id,
            conv.payment_method,
            conv.order_value
        ) as normalized_sort_order
      from jsonb_to_recordset(coalesce(p_conversions, '[]'::jsonb)) as conv(
        shopify_order_id text,
        payment_method text,
        order_value numeric,
        sort_order integer
      )
    ),
    latest_shopify as (
      select distinct on (s.order_id_clean)
        s.order_id_clean,
        s.name,
        s.tags,
        s.financial_status,
        s.fulfillment_status
      from public.shopify s
      join (
        select distinct nc.shopify_order_id_clean
        from normalized_conversions nc
        where nc.shopify_order_id_clean <> ''
      ) ids on ids.shopify_order_id_clean = s.order_id_clean
      order by
        s.order_id_clean,
        s.updated_at desc nulls last,
        s.created_at desc nulls last,
        s.auto_id desc
    )
    insert into public.abc_converted_orders (
      abc_lead_id,
      sort_order,
      shopify_order_id,
      shopify_order_id_clean,
      payment_method,
      order_value,
      matched_shopify_order_name,
      matched_shopify_tags,
      matched_shopify_financial_status,
      matched_shopify_status,
      matched_current_status,
      matched_cancelled_at,
      matched_master_order_id_clean,
      tag_missing,
      order_not_found,
      created_by_name,
      created_by_user_id,
      created_at,
      updated_at
    )
    select
      p_abc_lead_id,
      conv.normalized_sort_order,
      conv.shopify_order_id,
      conv.shopify_order_id_clean,
      nullif(trim(coalesce(conv.payment_method, '')), '') as payment_method,
      conv.order_value,
      s.name,
      s.tags,
      s.financial_status,
      s.fulfillment_status,
      mo.current_status,
      mo.cancelled_at,
      mo.order_id_clean,
      case
        when s.order_id_clean is null then false
        else not (
          exists (
            select 1
            from unnest(
              string_to_array(
                regexp_replace(replace(replace(replace(upper(coalesce(s.tags::text, '')), '{', ''), '}', ''), '"', ''), '\s+', '', 'g'),
                ','
              )
            ) as tag_value
            where tag_value like 'ABC\_%' escape '\'
          )
        )
      end as tag_missing,
      s.order_id_clean is null as order_not_found,
      p_agent_name,
      p_agent_user_id,
      v_now,
      v_now
    from normalized_conversions conv
    left join latest_shopify s
      on s.order_id_clean = conv.shopify_order_id_clean
    left join public.master_orders mo
      on mo.order_id_clean = s.order_id_clean;

    get diagnostics v_rows_inserted = row_count;
  end if;

  return jsonb_build_object(
    'lead_id', p_abc_lead_id,
    'remark', nullif(v_remark, ''),
    'rows_inserted', v_rows_inserted,
    'called_at', v_now
  );
end;
$$;
