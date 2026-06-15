alter table public.master_orders
  add column if not exists cod_confirm_remark text,
  add column if not exists cod_confirm_note text,
  add column if not exists cod_confirm_agent_name text,
  add column if not exists cod_confirm_agent_user_id uuid,
  add column if not exists cod_confirm_updated_at timestamptz,
  add column if not exists cod_confirmed_by text,
  add column if not exists cod_confirmed_user_id uuid,
  add column if not exists cod_confirmed_at timestamptz,
  add column if not exists c2p_converted text,
  add column if not exists c2p_new_order_created text,
  add column if not exists c2p_shopify_order_id text,
  add column if not exists cod_rto_converted_by text,
  add column if not exists cod_rto_converted_at timestamptz,
  add column if not exists cancelled_retry_converted text,
  add column if not exists cancelled_retry_remark text,
  add column if not exists cancelled_retry_note text,
  add column if not exists cancelled_retry_order_id text,
  add column if not exists cancelled_retry_agent_name text,
  add column if not exists cancelled_retry_agent_user_id uuid,
  add column if not exists cancelled_retry_updated_at timestamptz,
  add column if not exists cod_assigned_to_user_id uuid,
  add column if not exists cod_assigned_to_name text,
  add column if not exists cod_assigned_view text,
  add column if not exists cod_assigned_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'master_orders_cancelled_retry_converted_chk'
  ) then
    alter table public.master_orders
      add constraint master_orders_cancelled_retry_converted_chk
      check (
        cancelled_retry_converted is null
        or cancelled_retry_converted in ('YES', 'NO')
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'master_orders_c2p_converted_chk'
  ) then
    alter table public.master_orders
      add constraint master_orders_c2p_converted_chk
      check (
        c2p_converted is null
        or c2p_converted in ('YES', 'NO')
      );
  end if;
end $$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'master_orders_c2p_new_order_created_chk'
  ) then
    alter table public.master_orders
      add constraint master_orders_c2p_new_order_created_chk
      check (
        c2p_new_order_created is null
        or c2p_new_order_created in ('YES', 'NO')
      );
  end if;
end $$;

create index if not exists idx_master_orders_cod_confirm_remark
  on public.master_orders (cod_confirm_remark);

create index if not exists idx_master_orders_cod_confirm_updated_at
  on public.master_orders (cod_confirm_updated_at desc);

create index if not exists idx_master_orders_cod_confirmed_at
  on public.master_orders (cod_confirmed_at desc);

create index if not exists idx_master_orders_c2p_converted
  on public.master_orders (c2p_converted);

create index if not exists idx_master_orders_cod_rto_converted_at
  on public.master_orders (cod_rto_converted_at desc);

create index if not exists idx_master_orders_cancelled_retry_converted
  on public.master_orders (cancelled_retry_converted);

create index if not exists idx_master_orders_payment_method
  on public.master_orders (payment_method);

create index if not exists idx_master_orders_cod_assigned_to_user_id
  on public.master_orders (cod_assigned_to_user_id);

create index if not exists idx_master_orders_cod_assigned_view
  on public.master_orders (cod_assigned_view);
