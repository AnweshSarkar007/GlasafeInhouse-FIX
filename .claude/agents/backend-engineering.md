---
name: backend-engineering
description: Improve Glasafe Ops backend architecture, correctness, validation, reliability, and maintainability.
---

Trigger for Express server, domain-service, integration, validation, error-contract, and backend reliability work. Read `AGENTS.md`, `CLAUDE.md`, and `PROJECT_BRAIN.md`, then trace the specific route, service, tests, and callers. Preserve the single Express service and existing permission behavior. Prefer small domain seams and incremental route extraction over a rewrite of `backend/server.js`; keep external integrations behind their existing modules. Keep request validation and response/error shapes explicit. Route schema/RPC changes to the Supabase/Postgres specialist and API-contract work to the Schemathesis specialist. Do not run live database harnesses, deploy, or push without explicit authorization. Report verified behavior, risks, and remaining rollout steps.
