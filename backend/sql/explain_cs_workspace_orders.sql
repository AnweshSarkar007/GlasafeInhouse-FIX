-- Baseline measurement for the CS Workspace query.
-- Run in the Supabase SQL editor BEFORE and AFTER applying cs_workspace_indexes.sql
-- and compare "Execution Time" + the plan nodes on public.shopify.
--
-- What to look for BEFORE the index:
--   * a Seq Scan on public.shopify feeding a Sort, inside the latest_shopify CTE
--   * total Execution Time growing with the size of the shopify table
-- AFTER the index you should see the Seq Scan + Sort on shopify replaced by an
-- Index Scan (no sort) and a lower Execution Time.
--
-- This inlines the body of get_cs_workspace_orders_paginated_v2 with the default
-- "first load" filters (no search, all filters = ALL, page 1, size 50, desc).

EXPLAIN (ANALYZE, BUFFERS)
with params as (
  select
    ''::text as search,
    'ALL'::text as payment,
    'ALL'::text as action_type,
    'ALL'::text as work_status,
    'ALL'::text as store_credit_filter,
    'ALL'::text as assignment,
    null::uuid as current_user_id,
    1::integer as page,
    50::integer as page_size,
    'desc'::text as sort_dir
),
latest_shopify as (
  select distinct on (s.order_id_clean)
    s.order_id_clean,
    s.customer_id
  from public.shopify s
  where s.order_id_clean is not null
    and trim(s.order_id_clean) <> ''
  order by
    s.order_id_clean,
    s.updated_at desc nulls last,
    s.created_at desc nulls last,
    s.auto_id desc
),
base as (
  select
    mo.*,
    ls.customer_id,
    sc.store_credit,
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
    end as cs_latest_action_type
  from public.master_orders mo
  left join latest_shopify ls
    on ls.order_id_clean = mo.order_id_clean
  left join public.shopify_customers sc
    on sc.customer_id = ls.customer_id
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
      p.store_credit_filter = 'ALL'
      or (p.store_credit_filter = 'HAS_STORE_CREDIT' and coalesce(b.store_credit, 0) > 0)
      or (p.store_credit_filter = 'NO_STORE_CREDIT' and coalesce(b.store_credit, 0) <= 0)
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
)
select
  (select total_count from total) as total_count,
  count(*) as page_rows
from ordered;
