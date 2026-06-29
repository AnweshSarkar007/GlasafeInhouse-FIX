alter table public.master_orders
  add column if not exists cs_assigned_to_user_id uuid,
  add column if not exists cs_assigned_to_name text,
  add column if not exists cs_assigned_at timestamptz,
  add column if not exists cs_lead_replacement_by text,
  add column if not exists cs_lead_replacement_by_user_id uuid,
  add column if not exists cs_lead_replacement_at timestamptz,
  add column if not exists cs_lead_replacement_order_id text,
  add column if not exists cs_lead_replacement_notes text,
  add column if not exists cs_warehouse_debit_note_by text,
  add column if not exists cs_warehouse_debit_note_by_user_id uuid,
  add column if not exists cs_warehouse_debit_note_at timestamptz,
  add column if not exists cs_warehouse_debit_note_amount numeric(14,2),
  add column if not exists cs_warehouse_debit_note_notes text,
  add column if not exists cs_store_credit_issued_by text,
  add column if not exists cs_store_credit_issued_by_user_id uuid,
  add column if not exists cs_store_credit_issued_at timestamptz,
  add column if not exists cs_store_credit_issued_amount numeric(14,2),
  add column if not exists cs_store_credit_issued_notes text,
  add column if not exists cs_store_credit_issued_approved_by text,
  add column if not exists cs_refund_issued_by text,
  add column if not exists cs_refund_issued_by_user_id uuid,
  add column if not exists cs_refund_issued_at timestamptz,
  add column if not exists cs_refund_issued_amount numeric(14,2),
  add column if not exists cs_refund_issued_notes text,
  add column if not exists cs_refund_issued_approved_by text;

create index if not exists idx_master_orders_cs_assigned_to_user_id
  on public.master_orders (cs_assigned_to_user_id);

create index if not exists idx_master_orders_cs_lead_replacement_at
  on public.master_orders (cs_lead_replacement_at desc);

create index if not exists idx_master_orders_cs_warehouse_debit_note_at
  on public.master_orders (cs_warehouse_debit_note_at desc);

create index if not exists idx_master_orders_cs_store_credit_issued_at
  on public.master_orders (cs_store_credit_issued_at desc);

create index if not exists idx_master_orders_cs_refund_issued_at
  on public.master_orders (cs_refund_issued_at desc);

create index if not exists idx_master_orders_order_date_desc
  on public.master_orders (order_date desc);
