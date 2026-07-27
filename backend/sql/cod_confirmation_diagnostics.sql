-- Read-only COD confirmation diagnostics. Run each section separately in
-- Supabase and save the output with the rollout evidence.

-- 1. All live overloads and complete definitions.
select
  p.oid::regprocedure::text as signature,
  p.provolatile,
  p.proconfig,
  pg_get_functiondef(p.oid) as function_definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'get_cod_confirmation_orders_paginated'
order by p.oid;

-- 2. Live master_orders indexes and cumulative usage.
select
  i.schemaname,
  i.tablename,
  i.indexname,
  i.indexdef,
  coalesce(s.idx_scan, 0) as idx_scan,
  coalesce(s.idx_tup_read, 0) as idx_tup_read,
  coalesce(s.idx_tup_fetch, 0) as idx_tup_fetch
from pg_indexes i
left join pg_stat_user_indexes s
  on s.schemaname = i.schemaname
 and s.relname = i.tablename
 and s.indexrelname = i.indexname
where i.schemaname = 'public'
  and i.tablename = 'master_orders'
order by i.indexname;

-- 3. Table and index sizes/statistics.
select
  c.relname as table_name,
  pg_size_pretty(pg_relation_size(c.oid)) as table_size,
  pg_size_pretty(pg_indexes_size(c.oid)) as index_size,
  pg_size_pretty(pg_total_relation_size(c.oid)) as total_size,
  s.n_live_tup as estimated_live_rows,
  s.n_dead_tup as estimated_dead_rows,
  s.last_analyze,
  s.last_autoanalyze
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_stat_user_tables s
  on s.schemaname = n.nspname
 and s.relname = c.relname
where n.nspname = 'public'
  and c.relname = 'master_orders';

-- 4. Current RPC statistics.
select
  queryid,
  calls,
  round(total_exec_time::numeric, 2) as total_exec_time_ms,
  round(mean_exec_time::numeric, 2) as mean_exec_time_ms,
  rows,
  shared_blks_hit,
  shared_blks_read,
  temp_blks_read,
  temp_blks_written,
  round(temp_blks_read * 8192.0 / 1024 / 1024, 2) as temp_read_mb,
  round(temp_blks_written * 8192.0 / 1024 / 1024, 2) as temp_written_mb,
  query
from pg_stat_statements
where query ilike '%get_cod_confirmation_orders_paginated%'
order by total_exec_time desc;

-- 5. Common initial confirmation request.
explain (analyze, buffers, verbose, settings, format text)
select public.get_cod_confirmation_orders_paginated(
  '', null, null, 'COD_ONLY', 'UNFULFILLED', 'ACTIVE', 'ALL',
  'CONFIRMATION', 'ALL', null, 'ADMIN', 1, 50, 'asc'
);

-- 6. Recommended plan matrix: repeat section 5 for RETRY, CONVERSION,
-- populated search, date range, NOT_CONFIRMED, and a non-admin UUID.
