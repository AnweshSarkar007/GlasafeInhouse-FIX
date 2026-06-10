drop function if exists public.get_workspace_orders_paginated(
  text,
  text,
  text,
  integer,
  text,
  text,
  text,
  text,
  text,
  uuid,
  integer,
  integer
);

-- Canonical retained signature:
-- public.get_workspace_orders_paginated(
--   p_type text default 'NDR',
--   p_search text default '',
--   p_payment text default 'ALL',
--   p_transit_days integer default null,
--   p_previous_ndr text default 'ALL',
--   p_ndr_filter text default 'ALL',
--   p_rto_journey text default 'ALL',
--   p_transition_tag text default 'ALL',
--   p_current_user_id uuid default null,
--   p_page integer default 1,
--   p_page_size integer default 50
-- )
