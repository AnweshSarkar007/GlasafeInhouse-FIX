# Agent workflow

Read `CLAUDE.md` first. It is the detailed project guide and records deployment invariants. For substantial work, read `PROJECT_BRAIN.md`, then consult the project architect for cross-module design or routing. Check the roster below and use a specialist when its trigger fits.

## Project invariants

- The single Render service starts with `node server.js` from `backend/`; deploy configuration lives in the Render dashboard.
- A push to `origin/main` triggers deployment. Agents may prepare and commit local changes, but pushing is always an explicit human decision.
- Verify service availability before treating the documented Render hostname as live.
- SQL files in `backend/sql/` are manually applied in Supabase. A repository edit does not change the live database. Keep rollout/apply steps explicit and do not apply SQL or make other live-system changes without user authorization.
- Live Supabase harnesses and backfills are side-effecting; use only when explicitly requested. See `CLAUDE.md` for safe versus live harnesses.
- Preserve the existing single Express service and inline-per-page frontend structure unless a concrete, authorized task requires a change.

## Routing

- Project architect: boundaries, cross-module changes, design choices, task routing, roster ownership.
- Project brain: project purpose, workflows, and verified implementation knowledge.
- Supabase/Postgres specialist: schema, RPC, query performance, RLS, grants, indexes, and manually applied SQL compatibility. It does not execute live SQL or authorize external access.
- Backend engineering specialist: Express/service boundaries, request validation, error handling, reliability, and maintainable backend changes within the single-service design.
- API contract specialist: OpenAPI contract design and Schemathesis coverage for request, response, authorization, and multi-step API behavior. Use safe local fixtures for mutating endpoints.
- k6 load-testing specialist: workload modeling and Grafana k6 scripts for the 100–200-user target. Use non-production systems and non-destructive fixtures; a load plan does not authorize running traffic.
- For other work, use the primary agent or architect. Do not add a permanent role for one-off tasks. When recurring or high-consequence work has an independent scope and reusable expertise, check for overlap, create a focused role in each active runtime, and update this router/roster. This authorizes project agent-definition and routing edits only; it does not expand tool, network, or external-side-effect authorization.

Agent definitions are in `.agents/agents/` (Codex) and `.claude/agents/` (Claude Code). Keep equivalent roles aligned.

## Verification and documentation

Use the cheapest relevant checks; do not run the full test suite unless requested. Never run live-DB scripts as routine verification. At the end of every substantial task, the working agent reviews `PROJECT_BRAIN.md` and decides whether verified knowledge, unresolved product intent, feature/data/architecture/API docs, routing, or the roster needs a focused update. Record useful verified lessons, flag unclear intent, and surface repeated friction or reliability gaps. Keep unrelated cleanup or refactors as follow-up opportunities. This is a task-completion step, not a background process. After non-trivial work, append a dated entry to `docs/WORKLOG.md` using the protocol in `CLAUDE.md`.
