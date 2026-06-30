drop function if exists public.get_cs_workspace_orders_paginated(
  text, text, text, text, text, uuid, integer, integer, text
);

drop function if exists public.get_cs_workspace_orders_paginated(
  text, text, text, text, text, text, uuid, integer, integer, text
);

drop function if exists public.get_cs_workspace_orders_paginated_v2(
  text, text, text, text, text, text, uuid, integer, integer, text
);

create or replace function public.get_cs_workspace_orders_paginated_v2(
  p_search text default '',
  p_payment text default 'ALL',
  p_action_type text default 'ALL',
  p_work_status text default 'ALL',
  p_store_credit_filter text default 'ALL',
  p_assignment text default 'ALL',
  p_current_user_id uuid default null,
  p_page integer default 1,
  p_page_size integer default 50,
  p_sort_dir text default 'desc'
)
returns jsonb
language sql
stable
as $$
with params as (
  select
    trim(coalesce(p_search, '')) as search,
    upper(trim(coalesce(p_payment, 'ALL'))) as payment,
    upper(trim(coalesce(p_action_type, 'ALL'))) as action_type,
    upper(trim(coalesce(p_work_status, 'ALL'))) as work_status,
    upper(trim(coalesce(p_store_credit_filter, 'ALL'))) as store_credit_filter,
    upper(trim(coalesce(p_assignment, 'ALL'))) as assignment,
    p_current_user_id as current_user_id,
    greatest(coalesce(p_page, 1), 1) as page,
    least(greatest(coalesce(p_page_size, 50), 1), 1000) as page_size,
    case when lower(trim(coalesce(p_sort_dir, 'desc'))) = 'asc' then 'asc' else 'desc' end as sort_dir
),
base as (
  select
    mo.*,
    greatest(
      coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz),
      coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz),
      coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz),
      coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
    ) as cs_latest_at,
    case
      when greatest(
        coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz),
        coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz),
        coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz),
        coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
      ) = 'epoch'::timestamptz then ''
      when coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'LEAD_REPLACEMENT'
      when coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz) >= coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'WAREHOUSE_DEBIT_NOTE_RAISED'
      when coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'STORE_CREDIT_ISSUED'
      else 'REFUND_ISSUED'
    end as cs_latest_action_type,
    case
      when greatest(
        coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz),
        coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz),
        coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz),
        coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
      ) = 'epoch'::timestamptz then ''
      when coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_lead_replacement_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'Lead Replacement'
      when coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz) >= coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz)
       and coalesce(mo.cs_warehouse_debit_note_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'Warehouse Debit Note Raised'
      when coalesce(mo.cs_store_credit_issued_at, 'epoch'::timestamptz) >= coalesce(mo.cs_refund_issued_at, 'epoch'::timestamptz)
        then 'Store Credit Issued'
      else 'Refund Issued'
    end as cs_latest_action_label
  from public.master_orders mo
),
filtered as (
  select b.*
  from base b
  cross join params p
  where
    (
      p.search = ''
      or b.order_id_clean ilike '%' || p.search || '%'
      or b.order_id ilike '%' || p.search || '%'
      or coalesce(b.customer_name, '') ilike '%' || p.search || '%'
      or coalesce(b.phone, '') ilike '%' || p.search || '%'
      or coalesce(b.awb, '') ilike '%' || p.search || '%'
    )
    and (
      p.payment = 'ALL'
      or upper(trim(coalesce(b.payment_method, ''))) = p.payment
      or (p.payment = 'UNDEFINED' and upper(trim(coalesce(b.payment_method, ''))) not in ('COD', 'PREPAID'))
    )
    and (
      p.action_type = 'ALL'
      or b.cs_latest_action_type = p.action_type
    )
    and (
      p.work_status = 'ALL'
      or (p.work_status = 'WORKED' and b.cs_latest_action_type <> '')
      or (p.work_status = 'UNWORKED' and b.cs_latest_action_type = '')
    )
    and (
      p.assignment = 'ALL'
      or (p.assignment = 'MINE' and b.cs_assigned_to_user_id = p.current_user_id)
      or (p.assignment = 'UNASSIGNED' and b.cs_assigned_to_user_id is null)
      or (p.assignment = 'OTHERS' and b.cs_assigned_to_user_id is not null and b.cs_assigned_to_user_id <> p.current_user_id)
    )
),
total as (
  select count(*)::integer as total_count from filtered
),
ordered as (
  select f.*
  from filtered f, params p
  order by
    case when p.sort_dir = 'asc' then f.order_date end asc nulls last,
    case when p.sort_dir = 'desc' then f.order_date end desc nulls last,
    f.order_id_clean asc
  offset (select (page - 1) * page_size from params)
  limit (select page_size from params)
),
enriched as (
  select
    o.*,
    ls.customer_id,
    sc.store_credit
  from ordered o
  cross join params p
  left join lateral (
    select distinct on (s.order_id_clean)
      s.customer_id
    from public.shopify s
    where s.order_id_clean = o.order_id_clean
      and s.order_id_clean is not null
      and trim(s.order_id_clean) <> ''
    order by
      s.order_id_clean,
      s.updated_at desc nulls last,
      s.created_at desc nulls last,
      s.auto_id desc
  ) ls on true
  left join public.shopify_customers sc
    on sc.customer_id = ls.customer_id
  where
    p.store_credit_filter = 'ALL'
    or (p.store_credit_filter = 'HAS_STORE_CREDIT' and coalesce(sc.store_credit, 0) > 0)
    or (p.store_credit_filter = 'NO_STORE_CREDIT' and coalesce(sc.store_credit, 0) <= 0)
)
select jsonb_build_object(
  'totalCount', (select total_count from total),
  'data', coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'order_id_clean', o.order_id_clean,
          'order_id', o.order_id,
          'order_date', o.order_date,
          'customer_name', o.customer_name,
          'phone', o.phone,
          'payment_method', o.payment_method,
          'city', o.city,
          'state', o.state,
          'pincode', o.pincode,
          'order_total', o.order_total,
          'shopify_status', o.shopify_status,
          'current_status', o.current_status,
          'awb', o.awb,
          'courier_service', o.courier_service,
          'tracking_link', o.tracking_link,
          'customer_id', o.customer_id,
          'store_credit', o.store_credit,
          'cs_assigned_to_user_id', o.cs_assigned_to_user_id,
          'cs_assigned_to_name', o.cs_assigned_to_name,
          'cs_assigned_at', o.cs_assigned_at,
          'cs_lead_replacement_by', o.cs_lead_replacement_by,
          'cs_lead_replacement_by_user_id', o.cs_lead_replacement_by_user_id,
          'cs_lead_replacement_at', o.cs_lead_replacement_at,
          'cs_lead_replacement_order_id', o.cs_lead_replacement_order_id,
          'cs_lead_replacement_notes', o.cs_lead_replacement_notes,
          'cs_warehouse_debit_note_by', o.cs_warehouse_debit_note_by,
          'cs_warehouse_debit_note_by_user_id', o.cs_warehouse_debit_note_by_user_id,
          'cs_warehouse_debit_note_at', o.cs_warehouse_debit_note_at,
          'cs_warehouse_debit_note_amount', o.cs_warehouse_debit_note_amount,
          'cs_warehouse_debit_note_notes', o.cs_warehouse_debit_note_notes,
          'cs_store_credit_issued_by', o.cs_store_credit_issued_by,
          'cs_store_credit_issued_by_user_id', o.cs_store_credit_issued_by_user_id,
          'cs_store_credit_issued_at', o.cs_store_credit_issued_at,
          'cs_store_credit_issued_amount', o.cs_store_credit_issued_amount,
          'cs_store_credit_issued_notes', o.cs_store_credit_issued_notes,
          'cs_store_credit_issued_approved_by', o.cs_store_credit_issued_approved_by,
          'cs_refund_issued_by', o.cs_refund_issued_by,
          'cs_refund_issued_by_user_id', o.cs_refund_issued_by_user_id,
          'cs_refund_issued_at', o.cs_refund_issued_at,
          'cs_refund_issued_amount', o.cs_refund_issued_amount,
          'cs_refund_issued_notes', o.cs_refund_issued_notes,
          'cs_refund_issued_approved_by', o.cs_refund_issued_approved_by,
          'cs_latest_action_type', o.cs_latest_action_type,
          'cs_latest_action_label', o.cs_latest_action_label,
          'cs_latest_action_by', coalesce(
            o.cs_refund_issued_by,
            o.cs_store_credit_issued_by,
            o.cs_warehouse_debit_note_by,
            o.cs_lead_replacement_by,
            ''
          ),
          'cs_latest_action_at', nullif(o.cs_latest_at, 'epoch'::timestamptz),
          'cs_worked', o.cs_latest_action_type <> ''
        )
        order by
          case when (select sort_dir from params) = 'asc' then o.order_date end asc nulls last,
          case when (select sort_dir from params) = 'desc' then o.order_date end desc nulls last,
          o.order_id_clean asc
      )
      from enriched o
    ),
    '[]'::jsonb
  )
);
$$;

notify pgrst, 'reload schema';
