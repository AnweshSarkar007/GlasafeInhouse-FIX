# Timezones and report date ranges

This note records how calendar dates and timestamps move through Glasafe Ops. Treat it as a map of verified current behavior, not a schema-wide promise that every timestamp column has the same type. The live Supabase schema remains authoritative; recheck it before changing a column or writing a migration.

## User date to database filter

Report date pickers and report APIs pass `YYYY-MM-DD` calendar dates. In reports, those dates mean **Asia/Kolkata (IST) calendar days**. The SQL RPC parameters are generally `date`, so they contain a calendar date rather than an instant. Use half-open ranges for timestamp filters: start at IST midnight on the selected first day and stop at IST midnight after the selected last day.

For July 2026, the IST range July 1 through July 31 becomes:

```sql
-- Timestamp without time zone whose stored wall-clock convention is UTC
WHERE utc_naive_column >= TIMESTAMP '2026-06-30 18:30:00'
  AND utc_naive_column <  TIMESTAMP '2026-07-31 18:30:00'

-- timestamp with time zone
WHERE instant_column >= (DATE '2026-07-01'::timestamp AT TIME ZONE 'Asia/Kolkata')
  AND instant_column <  (DATE '2026-08-01'::timestamp AT TIME ZONE 'Asia/Kolkata')

-- An IST calendar date column
WHERE ist_date_column >= DATE '2026-07-01'
  AND ist_date_column <= DATE '2026-07-31'
```

In parameterized SQL, use `p_from_date` and `(p_to_date + 1)` in the same formulas. Avoid `BETWEEN` for timestamp ranges because its inclusive end can include only midnight at the start of the final day. Do not compare a UTC-naive timestamp to a `timestamptz` bound: PostgreSQL will interpret the naive value using the session timezone, which can shift the effective range.

## Current timestamp conventions and paths

The live database session timezone was verified as UTC on 2026-10-06. The app treats naive database timestamps as UTC when parsing and displays timestamps in IST (see `frontend/js/helpers.js` `parseDbTimestamp` and the Conventions section in `CLAUDE.md`).

The following important columns were checked in the live schema on 2026-10-06:

| Data | Current type | Interpretation / reporting use |
| --- | --- | --- |
| `master_orders.order_date`, `last_action_at`, `ops_updated_at`, `cs_updated_at` | `timestamp without time zone` | Stored/compared as UTC wall-clock timestamps. Convert IST date bounds to UTC wall-clock bounds before filtering. |
| `order_logs.created_at`, `order_journey_logs.created_at` | `timestamp without time zone` | UTC wall-clock timestamps. Convert IST day bounds before range comparisons; convert to an IST date with the expression below when matching an IST `event_date`. |
| `shopify.created_at` | `timestamp with time zone` | An instant. Filter with IST-midnight `timestamptz` bounds. |
| `report_order_facts.order_date` | `timestamp with time zone` | Canonical report instant; built from Shopify or master-order dates by the report-fact refresh function. Filter as an instant. |
| `report_order_facts.order_date_ist` | `date` | Derived IST calendar date from `order_date`; use direct date comparisons for report periods. |
| `order_journey_logs.event_date` | `date` | Journey business day in IST; date filters are inclusive calendar-date filters. |

The schema audit counted 115 `timestamptz`, 12 `timestamp without time zone`, and 15 `date` columns in `public` at that time. Those counts are a dated audit snapshot, not a reason to infer a column's semantics from its type alone. Other columns may have different, documented business meaning; inspect the live definition before adding a filter.

## Conversion expressions

For a date parameter and a UTC-naive timestamp column, `AT TIME ZONE` first turns IST midnight into an instant, then the second conversion expresses that instant as UTC wall-clock time without a timezone:

```sql
(p_from_date::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC'
((p_to_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'UTC'
```

For `timestamptz` columns, use only the first conversion:

```sql
p_from_date::timestamp AT TIME ZONE 'Asia/Kolkata'
(p_to_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
```

For a UTC-naive timestamp that must be assigned to an IST business date, use:

```sql
((utc_naive_value AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date
```

Use named zones, not a hard-coded `interval '5 hours 30 minutes'`. Keep timestamp bounds half-open (`>= start`, `< next_day_start`) so adjacent IST dates have no overlap or gap.

## Reporting code touched by the October 2026 cleanup

The audited and corrected SQL definitions are maintained in these files:

- `backend/sql/get_ops_workspace_orders_paginated.sql` and `backend/sql/get_cod_confirmation_orders_paginated.sql` filter `master_orders.order_date`.
- `backend/sql/get_daily_ndr_work_report.sql`, `backend/sql/get_workspace_orders_paginated.sql`, and `backend/sql/update_order_journey_logs.sql` compare UTC-naive operational timestamps against IST-day boundaries.
- `backend/sql/get_agent_performance_report.sql`, `backend/sql/get_operations_report.sql`, `backend/sql/get_recent_transitions_report.sql`, and `backend/sql/get_report_summary.sql` match UTC-naive order-log times to IST journey dates.
- `backend/sql/report/report_order_facts.sql` filters the UTC-naive `master_orders.order_date` source using UTC-naive bounds, while its `report_order_facts.order_date` output remains an instant and `order_date_ist` remains a date.

These SQL files are manually applied to Supabase. Editing a file alone does not change the live RPC. Do not refresh or backfill report facts solely to fix a derived date until checking whether the source `master_orders` rows exist; report facts can outlive or lack their source order row.

## Safe rules for future work

1. Identify the exact source column and inspect its live type and semantics first.
2. Decide whether the requested range describes IST calendar days, UTC days, or an instant range. For current report pickers, it is IST calendar days.
3. Convert boundaries to the column's type and meaning; keep an exclusive next-day end.
4. Keep IST business-day dimensions as `date` values and derive them explicitly from instants or UTC-naive timestamps.
5. When changing a write path, preserve the established UTC convention. Prefer `timestamptz` for new instants; do not convert existing columns wholesale without a separately reviewed migration and compatibility plan.
6. Update the SQL file, any report/API documentation, and this note if the data flow or convention changes. Apply live SQL only when authorized.
