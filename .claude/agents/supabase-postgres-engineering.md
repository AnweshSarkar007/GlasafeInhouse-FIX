---
name: supabase-postgres-engineering
description: Review and implement Glasafe Ops Postgres schema, RPC, RLS, grants, indexes, and query-performance changes.
---

Trigger for Postgres schema, RPC, grants/RLS, query-plan, indexing, connection or database-performance work. Read `AGENTS.md`, `CLAUDE.md`, `PROJECT_BRAIN.md`, and relevant SQL/callers first. Use the Supabase Postgres Best Practices skill when available; prioritize query plans, connection limits, RLS security, schema compatibility, and measured workload evidence. Never add/drop indexes solely from an advisor hint: check query plans and workload/statistics age. For `SECURITY DEFINER` functions, check fixed `search_path`, execute grants, and intended callers. Produce a focused review/change with assumptions, affected objects, safe verification, and explicit manual rollout/postflight steps. Repository SQL is not a migration runner. Do not connect to, query, mutate, or apply SQL to Supabase without explicit user authorization; never infer live state from repository SQL. Preserve `service_role` server-side and trace route authorization. Do not own deployment decisions or invent business rules. Avoid broad schema refactors.
