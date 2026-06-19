-- OPS Workspace bulk-action tracking columns on master_orders.
-- These are written by the OPS workspace bulk actions and are NEVER touched by
-- update_master_orders() (its ON CONFLICT DO UPDATE only sets the columns it
-- lists), so they persist across every Shopify/courier sync.
--
-- Safe to run more than once (ADD COLUMN IF NOT EXISTS).

ALTER TABLE public.master_orders
  ADD COLUMN IF NOT EXISTS quick_dispatch_status text,
  ADD COLUMN IF NOT EXISTS quick_dispatch_at timestamptz,
  ADD COLUMN IF NOT EXISTS quick_dispatch_by_name text,
  ADD COLUMN IF NOT EXISTS quick_dispatch_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS quick_dispatch_remarks text,
  ADD COLUMN IF NOT EXISTS cancelled_manually_at_shopify boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancelled_manually_at timestamptz,
  ADD COLUMN IF NOT EXISTS punch_status text,
  ADD COLUMN IF NOT EXISTS punched_at timestamptz,
  ADD COLUMN IF NOT EXISTS punched_by_name text,
  ADD COLUMN IF NOT EXISTS punched_by_user_id uuid,
  ADD COLUMN IF NOT EXISTS punch_remarks text,
  ADD COLUMN IF NOT EXISTS ops_assigned_to_user_id uuid,
  ADD COLUMN IF NOT EXISTS ops_assigned_to_name text,
  ADD COLUMN IF NOT EXISTS ops_assigned_at timestamptz;

-- Optional: speed up "show only quick-dispatched / manually-cancelled" filters.
CREATE INDEX IF NOT EXISTS idx_master_orders_quick_dispatch_status
  ON public.master_orders (quick_dispatch_status);

CREATE INDEX IF NOT EXISTS idx_master_orders_punch_status
  ON public.master_orders (punch_status);

CREATE INDEX IF NOT EXISTS idx_master_orders_cancelled_manually_at_shopify
  ON public.master_orders (cancelled_manually_at_shopify);

CREATE INDEX IF NOT EXISTS idx_master_orders_ops_assigned_to_user_id
  ON public.master_orders (ops_assigned_to_user_id);

CREATE INDEX IF NOT EXISTS idx_master_orders_quick_dispatch_by_user_id
  ON public.master_orders (quick_dispatch_by_user_id);

CREATE INDEX IF NOT EXISTS idx_master_orders_punched_by_user_id
  ON public.master_orders (punched_by_user_id);
