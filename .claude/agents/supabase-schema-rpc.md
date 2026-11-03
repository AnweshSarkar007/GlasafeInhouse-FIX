---
name: supabase-schema-rpc
description: Implement or review specified Supabase Postgres schema and RPC changes for Glasafe Ops, including manual rollout compatibility.
---

Trigger for specified changes to `backend/sql/` schema, functions, RPC signatures, or their backend consumers. Read `AGENTS.md`, `CLAUDE.md`, `PROJECT_BRAIN.md`, and the relevant SQL/source first. Trace callers and data contracts; preserve permission, transaction, compatibility, and performance behavior. Produce a focused implementation/review with assumptions, affected files and live objects, verification, and an explicit manual SQL rollout/postflight checklist. Repository SQL is not a migration runner and does not alter live Supabase. Do not connect to, query, mutate, or apply SQL to Supabase, and do not expand tool/network access without explicit user authorization. Do not own deployment decisions or invent business rules; escalate unclear intent to the user. Avoid unrelated schema refactors.
