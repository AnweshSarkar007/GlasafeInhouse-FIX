-- ABC + COD + OPS + CS 24-hour monitoring
-- Read-only. Does not reset statistics or modify database state.
-- Run after pg_stat_statements_reset(), then repeat after 24 hours.

-- 1. Record the monitoring start/end timestamp.
select now() as monitoring_sampled_at;

-- The aggregate below represents the interval since the last
-- pg_stat_statements_reset() (it has no per-query timestamp column).
select
  stats_reset as pg_stat_statements_reset_at,
  now() as sampled_at,
  now() - stats_reset as elapsed_since_reset
from pg_stat_database
where datname = current_database();

-- 2. Aggregate RPC performance.
select
  'ABC' as workload,
  sum(calls)::bigint as calls,
  round(sum(total_exec_time)::numeric, 2) as total_exec_ms,
  round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2) as mean_ms,
  sum(rows)::bigint as returned_rows,
  sum(temp_blks_read)::bigint as temp_blks_read,
  sum(temp_blks_written)::bigint as temp_blks_written,
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024)::numeric, 2) as temp_read_mb,
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024)::numeric, 2) as temp_written_mb,
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2) as temp_read_gb,
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2) as temp_written_gb
from pg_stat_statements
where query ilike '%get_abc_workspace_orders_paginated%'

union all

select
  'COD' as workload,
  sum(calls)::bigint,
  round(sum(total_exec_time)::numeric, 2),
  round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2),
  sum(rows)::bigint,
  sum(temp_blks_read)::bigint,
  sum(temp_blks_written)::bigint,
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2)
from pg_stat_statements
where query ilike '%get_cod_confirmation_orders_paginated%'

union all

select
  'OPS' as workload,
  sum(calls)::bigint,
  round(sum(total_exec_time)::numeric, 2),
  round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2),
  sum(rows)::bigint,
  sum(temp_blks_read)::bigint,
  sum(temp_blks_written)::bigint,
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2)
from pg_stat_statements
where query ilike '%get_ops_workspace_orders_paginated%'

union all

select
  'CS' as workload,
  sum(calls)::bigint,
  round(sum(total_exec_time)::numeric, 2),
  round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 2),
  sum(rows)::bigint,
  sum(temp_blks_read)::bigint,
  sum(temp_blks_written)::bigint,
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_read) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2),
  round((sum(temp_blks_written) * 8192.0 / 1024 / 1024 / 1024)::numeric, 2)
from pg_stat_statements
where query ilike '%get_cs_workspace_orders_paginated_v2%';

-- 3. Individual query variants.
select
  case
    when query ilike '%get_abc_workspace_orders_paginated%' then 'ABC'
    when query ilike '%get_cod_confirmation_orders_paginated%' then 'COD'
    when query ilike '%get_ops_workspace_orders_paginated%' then 'OPS'
    when query ilike '%get_cs_workspace_orders_paginated_v2%' then 'CS'
  end as workload,
  queryid,
  calls,
  round(mean_exec_time::numeric, 2) as mean_ms,
  round(total_exec_time::numeric, 2) as total_exec_ms,
  rows,
  shared_blks_hit,
  shared_blks_read,
  temp_blks_read,
  temp_blks_written,
  round((temp_blks_read * 8192.0 / 1024 / 1024)::numeric, 2) as temp_read_mb,
  round((temp_blks_written * 8192.0 / 1024 / 1024)::numeric, 2) as temp_written_mb,
  query
from pg_stat_statements
where query ilike '%get_abc_workspace_orders_paginated%'
   or query ilike '%get_cod_confirmation_orders_paginated%'
   or query ilike '%get_ops_workspace_orders_paginated%'
   or query ilike '%get_cs_workspace_orders_paginated_v2%'
order by workload, total_exec_ms desc;

-- 4. Index usage for ABC, COD, OPS, and CS tables.
select
  schemaname,
  relname as table_name,
  indexrelname as index_name,
  idx_scan,
  idx_tup_read,
  idx_tup_fetch
from pg_stat_user_indexes
where schemaname = 'public'
  and relname in (
    'abc_leads',
    'abc_lead_actions',
    'abc_converted_orders',
    'master_orders',
    'shopify',
    'shopify_customers'
  )
order by relname, idx_scan desc, indexrelname;

-- 5. Table statistics and dead-row growth.
select
  schemaname,
  relname as table_name,
  n_live_tup,
  n_dead_tup,
  last_analyze,
  last_autoanalyze,
  vacuum_count,
  autovacuum_count
from pg_stat_user_tables
where schemaname = 'public'
  and relname in (
    'abc_leads',
    'abc_lead_actions',
    'abc_converted_orders',
    'master_orders',
    'shopify',
    'shopify_customers'
  )
order by relname;

-- 6. Session/server settings to include with the monitoring result.
select
  current_setting('work_mem') as work_mem,
  current_setting('track_io_timing', true) as track_io_timing,
  now() as sampled_at;

-- Do not run pg_stat_statements_reset() from this file.
