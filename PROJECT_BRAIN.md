# Glasafe Ops project brain

## Purpose and people

Internal order-operations dashboard for Glasafe, a D2C e-commerce brand in India. It supports customer service, operations/warehouse, data/admin operators, team leads, and the founder in handling orders, delivery exceptions, work queues, reporting, and employee collaboration. Current detailed page catalog and workflows are in `CLAUDE.md`.

## Main workflows and invariants

- Courier and commerce data arrives through CSV uploads and Shopify/Uniware syncs, then feeds shared order state and workspaces. Preserve source mapping and canonical order-status behavior (`backend/services/courierStatus.js`, `backend/scripts/sync.js`).
- Staff process COD, dispatch, NDR/OFD/RTO, CS resolution, and abandoned-cart queues. Preserve permission checks on both server routes and UI; server behavior is authoritative (`CLAUDE.md` Auth model; `backend/server.js`).
- ABC retention eligibility is dynamic: an unassigned lead must be older than 30 hours and have no matching Shopify phone/email order during its first 30 hours. Existing assigned tickets remain visible and savable so an in-progress agent cannot lose work when the rule is rolled out. Live matching is cached in `abc_retention_matches`, maintained by lead/Shopify triggers, so the ABC listing does not rescan the full Shopify table on every request. Matching uses Shopify order, billing, and shipping phones plus email.
- Reports and founder views use backend calculations and Postgres RPCs; keep SQL contracts and consumers aligned (`backend/sql/`, `backend/services/reportEngine.js`, `backend/services/founderMetrics.js`). Founder Products persists completed calendar-month summaries in `founder_product_monthly_cache`, recomputes the open month, expires saved months daily, and honors the dashboard Refresh action to rebuild selected months.
- Team Performance productive time is calculated by `get_team_performance_dashboard_v2` from qualifying Ozontel login-detail session durations. The login-detail upload flow may extend one qualifying stored source row before the report reads it; this is deliberately a direct source-row adjustment, not a separate ledger.
- Founder Products' SKU sales table has client-side SKU-wise and productwise (product plus size across colors) views. Productwise rows derive from the selected range's component SKU rows and retain total delivered units as the allocation denominator (`frontend/founder-dashboard.html`).
- Founder Orders cancellation breakdowns are mutually exclusive, exclude RTO overlap, and are sourced from the canonical Shopify cancellation tag persisted in `report_order_facts.cancellation_tag`; unrecognized cancellation-like tags fall back to `Customer_Cancelled` and C2P spellings normalize to `C2P_Cancelled` (`backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_orders.sql`).
- Product component category rules and their source-map invariant are documented in `docs/PRODUCT_MAPPING.md`.
- Report date picker values are IST calendar dates; timestamp bounds must be converted for the specific database column type. See the verified column map, formulas, and affected SQL RPCs in `docs/TIMEZONES_AND_DATE_RANGES.md`.
- Chat supports direct/group conversations and tasks through REST and Socket.IO (`README.md`, `backend/services/chatCore.js`, `chatConversations.js`, and `socket.js`).

## Architecture and sources of truth

- Runtime and route map: `CLAUDE.md`; the app is one Express 5 service in `backend/server.js`, with static multi-page HTML under `frontend/` and reusable services/integrations under `backend/`.
- Data/schema: `backend/sql/` describes Supabase schema/RPCs, but is not a migration runner. Live schema is authoritative for deployed behavior; SQL application is manual and requires explicit authorization.
- Deployment: Render dashboard is the source of deploy configuration. Read `CLAUDE.md` Deployment section before changing/deploying; pushes to `origin/main` auto-deploy and are a human decision.
- API, pages, permissions, environment, and safe/live verification boundaries: `CLAUDE.md`.
- Shopify/Uniware details: `CLAUDE.md`, `docs/UNIWARE_SYNC.md`, and `docs/DEPLOY_UNIWARE_SYNC.md`.
- Chat details: source modules above and any chat-specific documentation. The README currently documents the chat feature; it is not the app-wide guide.
- Change history: `docs/WORKLOG.md`.

## Agent workflow

- Read `CLAUDE.md` and this brain for substantial tasks. Use the project architect for cross-module design/routing and consult the specialist roster in `AGENTS.md`.
- Codex and Claude Code agent definitions live in `.agents/agents/` and `.claude/agents/`.
- Specialist fit: Supabase/Postgres schema and RPC work is recurring and high-consequence because SQL is manually deployed to a live database. A focused schema/RPC specialist is warranted. Separate query optimizer, security, frontend, and workflow roles are not created now: current project context supports them as useful review lenses, but no independent recurring scope requiring permanent agents was established in this bootstrap.
- Verification: `npm test` from `backend/` is the regular suite, but run only when requested or required by task instructions. Safe jsdom harnesses are identified in `CLAUDE.md`; several scripts touch live Supabase and are never routine checks.

## Open questions and assumptions

- Product intent is documented primarily in `CLAUDE.md` and source; no separate product brief was found. Ask when a behavior decision cannot be inferred from those sources.
- The documented Render hostname had a `no-server` status on 2026-09-09. Recheck current availability before describing the service as live.

## Maintenance

Keep this file as an index. When a meaningful change makes a workflow, boundary, or invariant misleading, update this index and the smallest relevant detailed document. Append non-trivial change notes to `docs/WORKLOG.md` per `CLAUDE.md`.
