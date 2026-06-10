alter table public.master_orders
  add column if not exists assigned_to_user_id uuid,
  add column if not exists assigned_to_name text;
