-- Read-only CS Workspace baselines.
-- These calls measure the deployed RPC end-to-end. PostgreSQL may display the
-- SQL function call as a Result node; use pg_get_functiondef(...) and inline
-- the exact current body when node-level CTE diagnostics are required.

-- Initial load
explain (analyze, buffers, settings, verbose)
select public.get_cs_workspace_orders_paginated_v2(
  '', 'ALL', 'ALL', 'ALL', 'ALL', 'ALL', null, 1, 50, 'desc'
);

-- Search
explain (analyze, buffers, settings, verbose)
select public.get_cs_workspace_orders_paginated_v2(
  'awb-or-order-fragment', 'ALL', 'ALL', 'ALL', 'ALL', 'ALL', null, 1, 50, 'desc'
);

-- Payment, action, work-status, and store-credit filters
explain (analyze, buffers, settings, verbose)
select public.get_cs_workspace_orders_paginated_v2(
  '', 'COD', 'STORE_CREDIT_ISSUED', 'WORKED',
  'HAS_STORE_CREDIT', 'ALL', null, 1, 50, 'desc'
);

-- Assignment, page two, larger page, ascending sort
explain (analyze, buffers, settings, verbose)
select public.get_cs_workspace_orders_paginated_v2(
  '', 'ALL', 'ALL', 'UNWORKED', 'NO_STORE_CREDIT', 'MINE',
  '00000000-0000-0000-0000-000000000000'::uuid,
  2, 100, 'asc'
);

-- Current statistics interval and the target statement history
select
  stats_reset as pg_stat_statements_reset_at,
  now() as sampled_at,
  now() - stats_reset as elapsed_since_reset
from pg_stat_database
where datname = current_database();

select
  queryid,
  calls,
  round(total_exec_time::numeric, 2) as total_ms,
  round(mean_exec_time::numeric, 2) as mean_ms,
  rows,
  temp_blks_read,
  temp_blks_written,
  round(temp_blks_read * 8192.0 / 1024 / 1024, 2) as temp_read_mb,
  round(temp_blks_written * 8192.0 / 1024 / 1024, 2) as temp_written_mb,
  query
from pg_stat_statements
where query ilike '%get_cs_workspace_orders_paginated_v2%'
order by total_exec_time desc;
