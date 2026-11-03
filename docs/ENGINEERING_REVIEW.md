# Engineering system map and improvement plan

**Snapshot:** 2026-11-03. This is a source and production-advisor review, not a line-by-line security audit or load test. It records initial GLASAFE findings and the authorized fixes verified on the `GLASAFE OPS` Supabase project.

## 1. How the system is put together

```mermaid
flowchart LR
  U[Glasafe operators] --> F[11 static HTML pages]
  F --> E[One Express 5 service\nbackend/server.js]
  E --> S[16 domain services]
  E --> R[Socket.IO chat]
  S --> DB[Supabase Postgres\ntables and RPCs]
  S --> X[Shopify, Uniware, courier/data integrations]
  J[Operator and scheduled scripts] --> S
  T[23 Node test files] --> E
  T --> S
```

| Layer | Current shape | Source of truth |
| --- | --- | --- |
| Frontend | 11 static HTML pages, with page-local inline styles/scripts and shared CSS/JS | `frontend/`, `CLAUDE.md` |
| HTTP and realtime | One Express 5 app; about 7,580 lines and 146 route registrations in `backend/server.js`; Socket.IO is initialized by the same service | `backend/server.js` |
| Domain code | 16 service modules plus separate Shopify and Uniware integration folders | `backend/services/`, `backend/shopify/`, `backend/uniware/` |
| Data | Supabase Postgres through the server-side Supabase client; 68 checked-in SQL files are manually applied, not run by a migration tool | `backend/sql/`, `CLAUDE.md` |
| Jobs | CSV sync, Shopify sync, customer sync, Uniware sync, and bounded report-fact refresh entrypoints | `backend/scripts/` |
| Verification | 23 Node test files; Lefthook runs Gitleaks, Knip, jscpd, and OSV-Scanner at pre-commit | `backend/test/`, `lefthook.yml` |
| Delivery | One Render service. A push to `origin/main` triggers deployment; there is no checked-in CI workflow in this repository snapshot | `CLAUDE.md`, repository root |

The most useful existing maps are `CLAUDE.md` (runtime, security, data, and deployment invariants), `PROJECT_BRAIN.md` (verified workflows and source pointers), `README.md` (operator-facing feature guide), feature documents under `docs/`, and `docs/WORKLOG.md` (change history). Keep those as the detailed sources; this file connects them to an engineering improvement sequence.

## 2. Findings against the requested engineering requirements

| Engineering requirement | Selected tool/practice | Priority | What already exists | Main gap and next move |
| --- | --- | --- | --- | --- |
| PostgreSQL engineering | Supabase Postgres Best Practices | Critical | A dedicated schema/RPC agent; SQL definitions and query indexes; report-fact and monthly report caches; RLS enabled on most listed tables | Live GLASAFE exposures are closed: `chat_messages` now has RLS enabled and no `anon`/`authenticated` table privileges; `refresh_report_order_facts(...)` is fixed to `pg_catalog, public` and executable only by `service_role` among API roles. The backend service-role workflows retain access. The all-NULL full refresh remains available only to trusted server code. |
| Backend design and code quality | Software Backend Engineering | Critical | One stable Express service with a test import guard; 16 domain services; separate vendor integration modules; explicit auth/permission checks on route families; useful project architecture docs | The route/composition layer remains about 7,560 lines with 146 route registrations. Extract route groups gradually as work touches them, keep services focused, and centralize request validation and error shapes where real duplication appears. Avoid a big-bang rewrite. |
| API correctness | Schemathesis | High | 23 Node test files cover core services, selected APIs, workflows, and frontends; auth and response logic is exercised by focused tests | No OpenAPI contract or Schemathesis configuration was found. Document actual paths, auth scopes, request/response schemas, status codes, and errors by route family; start with read-only endpoints, then add stateful workflows and mutations against disposable local fixtures. |
| 100–200 concurrent user testing | Grafana k6 | High | Existing request timing and error logs provide a starting point; report caching and batched operations are already part of the design | No k6 scenarios or checked-in load-test workflow were found. Define realistic user journeys and a baseline first. Test 25→50→100→150→200 virtual users in staging; separately model target request/workflow arrival rates. Set thresholds from observed service goals, not guesses. |

### GLASAFE advisor and postflight snapshot

On 2026-11-03, Supabase advisors reported:

- **Chat exposure (fixed live):** The pre-change check found RLS disabled and all four CRUD grants for `anon`/`authenticated`. GLASAFE now has RLS enabled and those role grants are false; `service_role` retains CRUD access for backend chat and task routes. This follows Supabase guidance for exposed-schema tables ([RLS linter](https://supabase.com/docs/guides/database/database-linter?lint=0013_rls_disabled_in_public)).
- **Critical RPC exposure (fixed live):** Before the change, `refresh_report_order_facts` was `SECURITY DEFINER`, executable by client roles, and had no fixed `search_path`. Its checked-in SQL defaults all arguments to NULL and the all-NULL branch truncates/rebuilds the facts table. GLASAFE now denies `anon`/`authenticated` execution, grants it to `service_role`, and pins `search_path` to `pg_catalog, public`. The backend caller uses the service-role client. The RPC was not invoked during review. Supabase documents revoking execute for unintended exposed definer functions ([advisor guidance](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable)).
- **Creator workflow gap (fixed locally):** The Approach service now requires `quotation_status='accepted'`, or an already completed Approach with NULL/`negotiating` status as the UI's existing backward-compatible rule allows. The update also includes a conditional status filter to guard against status changes between read and write. This backend change is not deployed.
- **Upload memory risk (fixed locally):** Execution, Payment, and Approach retain their 20 MB per-file and existing file-count limits, but Multer now spools files to OS temporary storage. The routes read and upload one file at a time, then remove temporary files on success or failure. This backend change is not deployed.
- **Remaining function review:** The post-change advisor reports 20 mutable-search-path functions. A metadata query found ten remaining `SECURITY DEFINER` functions in that set; all are executable by `service_role` only, with `anon` and `authenticated` denied. Do not bulk-change their paths without checking each function's qualified and extension references; `anon` and `authenticated` cannot create objects in `public`.
- **Informational review items:** 37 tables have RLS enabled with no policies, including `chat_messages` after hardening. Given the server-side service-role architecture, that may be deliberate; verify grants and intended client access instead of adding broad policies.
- **Performance review items:** 7 foreign keys without a covering index; one duplicate index pair on `public.shopify`; 92 indexes marked unused; Auth uses a fixed 10-connection allocation.

Do not drop indexes solely because the advisor calls them unused; confirm the statistics window, query plans, and production workload first. Supabase's current guidance recommends measuring RLS cost and indexing policy filter columns rather than disabling RLS in production ([RLS performance](https://supabase.com/docs/guides/database/postgres/row-level-security-performance), [RLS setup](https://supabase.com/docs/guides/database/postgres/row-level-security)).

## 3. Improvement order

### P0 — Close database exposure paths

1. **Done live:** The manual SQL in `backend/sql/harden_chat_and_report_refresh_access.sql` was applied to GLASAFE OPS and postflight checks confirmed client-role denial and service-role access. The full refresh behavior remains available to its trusted server caller.
2. **Done locally:** Approach saves enforce accepted status, with the existing completed-Approach legacy path retained. Deploy is required before production HTTP requests use the guard.
3. **Done locally:** Creator Execution, Payment, and Approach uploads no longer retain file buffers in process memory while Multer parses requests. Existing file-size/count limits and Storage destinations remain unchanged. Deploy is required.
4. Continue a function-by-function review of remaining service-role-only `SECURITY DEFINER` functions before changing their search paths. Keep SQL changes manually reviewed and postflight-verified.

### P1 — Make API behavior measurable and repeatable

1. Establish CI for the existing safe test suite and repository checks; preserve the current Lefthook pre-commit checks.
2. Add OpenAPI 3.1 documentation in bounded route groups. Treat source behavior as authoritative and record authentication, permissions, errors, pagination, and side effects.
3. Run Schemathesis against a local app with safe test credentials. Start with read-only routes; add stateful create/read/update flows only where fixture setup and cleanup are deterministic. Schemathesis stateful testing chains operations using IDs and other data returned by earlier calls ([official guide](https://schemathesis.readthedocs.io/en/stable/explanations/stateful/)).

### P1 — Improve backend boundaries without a rewrite

Extract one route family at a time from `server.js`, with existing behavior covered before moving it. Keep business rules in domain services, integrations behind vendor modules, permission checks explicit, and request/response validation at the API boundary. Use the API contract and service tests as the guardrail for each extraction.

### P2 — Establish and expand load coverage

1. Select a staging environment with synthetic data and no real Shopify/courier side effects.
2. Record a baseline for login, primary workspace reads, report reads, chat polling/socket flows, and representative writes.
3. Increase sustained VUs in steps through 100 and 200. Separately use an arrival-rate model when the requirement is a fixed throughput: k6's arrival-rate executor starts iterations independently of response time, unlike a VU-driven workload ([arrival-rate guide](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/ramping-arrival-rate/)).
4. Define pass/fail thresholds for errors and latency after the baseline; k6 thresholds can fail an automated run when those expectations are missed ([thresholds guide](https://grafana.com/docs/k6/latest/using-k6/thresholds/)). Capture Render resource use, Supabase/Postgres latency and connections, and endpoint p95/p99 alongside k6 output.

## 4. Reusable project specialist roles

This repository routes reusable expertise through paired Codex and Claude Code specialist definitions. It does not have a separate project skill directory today, so avoid introducing a second, duplicate instruction system.

| Specialist | Trigger |
| --- | --- |
| Supabase/Postgres engineering | Schema/RPC changes, RLS/grants, query plans, indexes, or database capacity |
| Backend engineering | Express/service architecture, validation, errors, reliability, or backend quality |
| API contract testing | OpenAPI design, Schemathesis setup, endpoint contract or stateful workflow testing |
| k6 load testing | Capacity planning, workload modeling, performance thresholds, or 100–200-user testing |

The project architect owns routing and roster changes. All live SQL, API fuzzing against remote systems, load generation, pushes, and deployments still require the authorization defined in `AGENTS.md` and `CLAUDE.md`.

## 5. Review boundaries

This review used source inventory, documentation, Supabase advisors/metadata, and postflight privilege checks. The two live database hardening changes were authorized and applied only to GLASAFE OPS. Local backend changes passed Node syntax checks and `git diff --check`; application tests, API fuzz traffic, and load tests were not run. No push or deployment was made. Performance advisor items remain workload-review tasks; no index was changed.
