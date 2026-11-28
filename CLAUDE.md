# Glasafe Ops

Internal order-operations dashboard for Glasafe, a D2C e-commerce brand (India; INR, IST). Single Express 5 service (`backend/server.js`, ~5,200 lines, ~81 routes) serves both a JSON API and a static multi-page HTML frontend (`frontend/`), backed by Supabase Postgres. The verified Render workspace host is `https://glasafe-ops-ofd-ndr-rto.onrender.com`.

**Read this file first in any new session.** After finishing a task, follow the [Worklog protocol](#worklog-protocol) below and update this file if architecture or commands changed.

## Architecture map

- `backend/server.js` - the entire app: CORS/auth/cookie middleware, ~81 route registrations (JSON API + per-page `sendFile` routes + `express.static(FRONTEND_DIR)` for css/js/assets), `module.exports = app` with a `require.main === module` guard so tests can import it without binding a port.
- `backend/services/` - app/domain services that are not one-off operator scripts and are not specific to one external vendor. Current files: `courierStatus.js` (Delhivery/Shadowfax/Shiprocket status -> canonical `final_status`), `shadowfaxImport.js` (Shadowfax daily-report mapping, date parsing, dedupe, and unmapped-status grouping), `reportEngine.js` (Node-side report fallback + journey-transition derivation), `csWorkspace.js` (CS action config/validation), `updateMasterOrders.js` (batched RPC writer with retry), `syncService.js` (sync-log summaries), `paymentMethod.js`, `workspaceOrderFilters.js`, `chatCore.js` (1:1 chat/task data layer), `chatConversations.js` (group-aware conversation data layer), `socket.js` (Socket.IO realtime layer).
- `backend/services/incentiveEngine.js` contains the pure monthly incentive slab and pool computation used by the admin Incentive Engine report.
- `backend/services/influencerCore.js` validates creator/work/follow-up inputs and provides the authenticated service-role persistence boundary. The creator workspace APIs use `creator_profiles` and `creator_works`; work assignments are independent of a creator's default handler, and `creator_work_assignment_history` records each assignee period and who made the reassignment. The paginated global work directory returns lightweight rows and individual work details hydrate the linked legacy `influencers` row for the deal history view. Legacy workflow endpoints still use linked `influencers` rows as a compatibility store. `backend/sql/creator_profiles_and_works.sql` is the manually applied additive migration and includes the profile/work backfill, atomic work-creation RPC, and compatibility trigger. `backend/sql/creator_work_assignment_history.sql` snapshots the profile handler on each work, backfills existing assignments, and adds work-scoped reassignment history; `backend/sql/creator_work_assignment_indexes.sql` adds assignee/audit foreign-key indexes. Both migrations were applied to GLASAFE Supabase on 2026-11-05. Do not remove legacy campaign fields or routes until stage writers move directly to work IDs.
- `backend/scripts/` - operational entrypoints and harnesses only. These files answer "what command does a human or `server.js` run?" Current files: `sync.js` (CSV importer -> per-source tables -> `update_master_orders` RPC), thin wrappers `fetch-shopify.js` / `fetch-shopify-customers.js` (Shopify sync entrypoints), `manage-user.js`, plus 3 manual test harnesses (see [How to run & test](#how-to-run--test)).
- `backend/shopify/` - Shopify integration code only, grouped by responsibility so the tree explains intent:
  - `client/` - authenticated Shopify transport, currently `graphqlClient.js`.
  - `orders/` - Shopify order sync flow, currently `orderSync.js`.
  - `customers/` - Shopify customer sync flow, currently `customerSync.js`.
  - `storeCredit/` - store-credit-specific enrichment, currently `storeCreditService.js`.
  - `shared/` - helpers reused by multiple Shopify flows, currently `syncConfig.js` and `money.js`.
- `backend/uniware/` - read-only Uniware OMS integration: `client/` handles OAuth/REST, `shared/` contains normalization and event-diff helpers, and `orders/` owns sync orchestration/run tracking.
- `backend/sql/` - the `.sql` files defining the live Postgres schema: one file per RPC/table/view plus shared helper functions. One-off migrations are generally not kept here; `creator_profiles_and_works.sql` is an explicit reviewed rollout artifact because it performs a data-preserving multi-table backfill. SQL is always applied manually. **Repository SQL does not change live state** - see the hazard callout in [Database](#database-supabase).
- `frontend/*.html` - the legacy multi-page UI. The Founder Dashboard is the authorized exception: its legacy page remains for rollback while the React source/build lives under `backend/founder-ui/`.
- `frontend/js/premium-ux.js` -> `window.PremiumUX` / `window.apiFetch` - transport (fetch wrapper with credentials, JSON helper) + UX chrome (toasts, button/section loading states, dialog handling, nav-link highlighting).
- `frontend/js/session-guard.js` - compatibility no-op loaded in `<head>` on the 10 protected pages; refresh keeps an authenticated session (see [Auth model](#auth-model)).
- `frontend/js/helpers.js` -> `window.WorkspaceUtils` - shared formatting/parsing utilities (`escapeHtml`, `formatMoney`, `formatDate`, `parseDbTimestamp`, `debounce`, sort-direction persistence).
- `frontend/css/premium-ux.css`, `frontend/css/workspace-theme.css` - shared design tokens/components.

#### Founder Dashboard React migration

- `backend/founder-ui/` is the TypeScript/Vite React application for the seven Founder Dashboard sections. Its generated output is `backend/dist/founder/` and is ignored as build output.
- From `backend/`, use `npm run founder:typecheck`, `npm run founder:build`, `npm run founder:watch`, and `npm run founder:test`. The Render build command should run `npm ci --include=dev && npm run founder:typecheck && npm run founder:build`; the start command remains `node server.js`.
- `FOUNDER_DASHBOARD_UI` controls rollout: `legacy` (or unset) serves the existing HTML, `preview` serves React only with `?ui=react`, and `react` serves React by default. `?ui=legacy` always serves the legacy page. Authentication and founder permissions run before selection, including case-variant and encoded page paths.
- React reuses the existing same-origin API contracts and `PremiumUX.apiJson()` transport. Shared navigation, logout, session guard, and chat remain outside the React root; no Supabase access is moved to the browser.

### Backend file meaning

**Folder rule:** `backend/scripts/` holds runnable entrypoints and manual harnesses; `backend/services/` holds reusable app/domain logic; `backend/shopify/` holds Shopify-specific integration internals.

#### Scripts

| File | What it is for | Why it lives there |
|---|---|---|
| `backend/scripts/sync.js` | Main CSV ingestion command for Delhivery, Shadowfax, Shiprocket, ABC, Kwikengage, and Ozontel uploads; dedupes source rows, upserts source tables, then calls `update_master_orders` | `scripts/` is for operator-run or server-spawned entrypoints, not reusable library code |
| `backend/scripts/manage-user.js` | Interactive CLI for creating users, resetting passwords, and toggling active status in `employee_users` | It is a one-off admin command, so it belongs in `scripts/` rather than request-path service code |
| `backend/scripts/fetch-shopify.js` | CLI/server entrypoint for Shopify order sync | `scripts/` is for runnable commands and wrappers |
| `backend/scripts/fetch-shopify-customers.js` | CLI/server entrypoint for Shopify customer sync | `scripts/` is for runnable commands and wrappers |
| `backend/scripts/fetch-uniware-orders.js` | CLI/server entrypoint for incremental or single-order Uniware sync | `scripts/` is for runnable commands and wrappers |
| `backend/scripts/uniware-backfill.js` | Operator-only bounded Uniware order backfill; requires a start date | `scripts/` is for runnable operational commands |
| `backend/scripts/refresh-report-facts.js` | Month-wise live-DB backfill for `report_order_facts`, chunked to avoid timeout-prone full-table refreshes | `scripts/` is for runnable operational commands, and this one is intentionally operator-run |
| `backend/scripts/remap-shadowfax-statuses.js` | Recomputes canonical Shadowfax statuses from saved raw fields; read-only by default, while `--apply` updates changed source rows and refreshes matching master orders | A mapping change does not rewrite already imported rows, so corrections require a deliberate operator action |
| `backend/scripts/test-work-ui.js` | Safe jsdom harness that loads `work.html`, stubs `fetch`, and checks client-side workspace behavior without touching Supabase | It is a manual verification harness, not an application service and not part of the regular test runner |
| `backend/scripts/test-chat-notify.js` | Safe jsdom harness that boots `chat.js` against a stubbed socket/Notification API and checks the focused-vs-unfocused notification split, cross-tab de-duplication, notification shape, in-page popup, permission affordances, the group-creation/GROUP-notification flow, and assigning a staged image as a task. Client-only - server-side room auto-join and broadcast fan-out are not covered here | It is a manual verification harness, not an application service and not part of the regular test runner |
| `backend/scripts/test-founder-ui.js` | Safe jsdom harness that loads `founder-dashboard.html`, stubs dashboard responses, and checks cancellation-breakdown expansion, refresh preservation, and zero-safe values | It is a manual verification harness, not an application service and not part of the regular test runner |
| `backend/scripts/test-reports.js` | Manual end-to-end report harness that boots the app, seeds synthetic data in live Supabase, and checks report behavior | It is an operator test script with side effects, so it stays in `scripts/` and outside `npm test` |
| `backend/scripts/test-workspace-save.js` | Manual live-DB harness for workspace save flows, including temporary users, order mutations, and cleanup | It is a deliberate operational test entrypoint with side effects, not reusable runtime logic |

#### Services

| File | What it is for | Why it lives there |
|---|---|---|
| `backend/services/courierStatus.js` | Normalizes raw Delhivery, Shadowfax, and Shiprocket shipment states into Glasafe's canonical delivery status model; unknown Shadowfax values are marked for review and use `OTHER` | This logic is reusable domain behavior shared by sync/import flows, not a standalone command |
| `backend/services/shadowfaxImport.js` | Maps Shadowfax daily report rows, parses India-local timestamps, keeps one latest row per AWB within a file, and groups unmapped raw status/category combinations | It is pure reusable import logic, separate from the operator entrypoint and Supabase writes |
| `backend/services/reportEngine.js` | Node-side report computation helpers: IST date math, journey-transition attribution, chunked Supabase reads, and fallback report assembly | It is reusable reporting domain logic used by app routes/tests rather than a runnable script |
| `backend/services/csWorkspace.js` | Canonical CS action definitions plus validation, normalization, patch-building, and summary generation for lead replacement, debit note, store credit, and refund actions | It centralizes CS workspace business rules so routes do not duplicate workflow logic |
| `backend/services/founderMetrics.js` | Founder-dashboard math helpers for P&L summaries, packaging buckets, and marketing overview derivation | It centralizes reusable founder reporting calculations so routes can stay thin and the frontend can render backend-derived values |
| `backend/services/updateMasterOrders.js` | Batched RPC orchestrator for `update_master_orders`, `update_order_journey_logs`, and `refresh_report_order_facts`, including retry and perf logging | It is shared backend write-orchestration logic that multiple sync entrypoints can call |
| `backend/services/chatCore.js` | 1:1 chat data layer: messages, 1:1-only tasks (assign/complete/acknowledge; tasks may link `master_orders.order_id_clean` through `chat_messages` metadata), directory | Tasks stay 1:1-only by design, so this file keeps owning them even after the group-messaging migration; its pre-migration `getConversations`/`getThreadMessages`/`getUnreadCounts`/`hideConversation` are left in place as dead code for rollback safety |
| `backend/services/chatConversations.js` | Group-aware conversation data layer: create/get-or-create 1:1 and group conversations, membership (add/remove/leave, admin-gated removal), conversation-scoped messages/pagination/unread/hide | Centralizes the `chat_conversations`/`chat_conversation_members` model so routes and the socket layer share one implementation instead of duplicating conversation logic |
| `backend/services/socket.js` | Socket.IO realtime layer: JWT-cookie auth handshake, per-user (`user:<id>`) and per-conversation (`conversation:<id>`) rooms, presence, message/task events | Centralizes the one long-running realtime connection so REST routes (which run outside its closure) can mirror its broadcasts via `emitToUser`/`emitToConversation` |
| `backend/services/syncService.js` | Shared sync-status readers and log-text parsers used to summarize import/sync runs and downstream `updateMasterOrders` outcomes | It is reusable application logic for sync monitoring, not a direct entrypoint |
| `backend/services/paymentMethod.js` | Derives Glasafe payment-method classification from Shopify order payloads, including store-credit handling and amount inspection | It is domain logic reused by Shopify ingestion/mapping, not a command wrapper |
| `backend/services/workspaceOrderFilters.js` | Pure helpers that decide whether an order belongs in the NDR, OFD, or RTO workspace queues based on canonical status and delivered/cancelled signals | It isolates queue-membership rules so filters stay reusable and testable outside route handlers |

#### Shopify modules

| File | What it is for | Why it lives there |
|---|---|---|
| `backend/shopify/client/graphqlClient.js` | Shared authenticated Shopify GraphQL POST + retry behavior | `client/` holds vendor transport code |
| `backend/shopify/storeCredit/storeCreditService.js` | Fetches Shopify customer `storeCreditAccounts` totals | `storeCredit/` names the business concept directly |
| `backend/shopify/orders/orderSync.js` | Order backfill config, fetch, row mapping, upsert, `updateMasterOrders` handoff | `orders/` owns order-sync behavior |
| `backend/shopify/customers/customerSync.js` | Customer fetch, store-credit enrichment, row mapping, upsert | `customers/` owns customer-sync behavior |
| `backend/shopify/shared/syncConfig.js` | Shared CLI/env date parsing and backfill window helpers | `shared/` is for Shopify helpers used by multiple flows |
| `backend/shopify/shared/money.js` | Shared Shopify money payload parsing | `shared/` is for cross-flow utility code |

#### Uniware modules

| File | What it is for | Why it lives there |
|---|---|---|
| `backend/uniware/client/oauthClient.js` | Caches and refreshes Uniware OAuth tokens | `client/` owns authenticated transport setup |
| `backend/uniware/client/restClient.js` | Authenticated Uniware REST POST with retry and one-time 401 refresh | `client/` owns vendor HTTP behavior |
| `backend/uniware/client/index.js` | Sale-order search/get endpoints and unused endpoint placeholders | `client/` exposes the Uniware API operations |
| `backend/uniware/shared/normalize.js` | Pure order/item/shipment field mapping and timestamp/payment normalization | `shared/` contains reusable, I/O-free transformations |
| `backend/uniware/shared/eventDiff.js` | Pure transition detection for Uniware order events | `shared/` isolates event semantics for testing |
| `backend/uniware/orders/orderSync.js` | Incremental, single-order, and bounded backfill orchestration with Supabase upserts | `orders/` owns order-sync behavior |
| `backend/uniware/orders/syncRunTracking.js` | Durable sync-run lifecycle and active-run lookup | `orders/` owns sync operational state |

### Page catalog

| Page | Purpose | Primary users |
|---|---|---|
| `login.html` | Email/password login | everyone |
| `index.html` | CSV upload portal (Delhivery/Shadowfax/Shiprocket/ABC/Kwikengage/Ozontel) + unmapped Shadowfax status review + Shopify sync trigger | data/admin operators |
| `work.html` | NDR/OFD/RTO delivery-exception queue, CS+OPS update tabs, remark history | CS + Ops agents |
| `ops-workspace.html` | Dispatch tracking: Punched / Quick Dispatched marking, bulk actions, CSV import | Ops/warehouse team |
| `cod-confirmation.html` | Confirm COD orders before dispatch, COD->prepaid conversion | CS / COD-confirmation agents |
| `cs-workspace.html` | Post-delivery resolution: lead replacement, debit note, store credit, refund | Customer Service |
| `abc-workspace.html` | Abandoned-cart calling queue | ABC/tele-sales agents |
| `report.html` | Team + operational reports (COD/ABC/OPS team, OFD-NDR-RTO, agent, team performance, admin Incentive Engine) | team leads + admins |
| `influencer-followup.html` | Creator workspace with Creator List (reusable profiles plus Add Creator), Work List (Add Work form and date-descending paginated work directory), and an Admin-only Founder Decision Dashboard. Approach records the Creator Quotation and never requires Founder review. Negotiation stores quotation rounds; the handler can accept a final price at or below 30% of the Creator Quotation when it is below ₹15,000. Prices above the 30% limit or at/above ₹15,000 require explicit Founder approval. Payment AD Rights rows with saved invoices are immutable; submitting an approval request locks rate and months while pending and after approval. New invoice uploads or replacements require Founder approval; the Founder queue shows each creator’s saved Execution Link from influencers.execution_link. Apply backend/sql/creator_ad_rights_approval.sql manually before deploying. A handler with Negotiation access may reject a work at any point before Negotiation completion by saving a required reason through `PATCH /api/influencers/:id/negotiation/rejection`; the existing Founder-only rejection route remains reserved for Founder decisions. Work assignee filters and assignment controls offer only active Social and Performance employees, and the assignment API enforces the same designation rule. Work details open from the Founder queue and Work List. Decision, Approach, Negotiation, Execution, and Payment remain permission-gated. Existing workflow APIs stay linked by `creator_works.legacy_influencer_id` during this compatibility phase. `backend/sql/creator_negotiation_founder_request_only.sql` was applied to the configured GLASAFE Supabase project on 2026-11-05; it updates the live trigger and clears stale initial-quote approval rows. | signed-in staff; stage writers; Admin Founder Decision Dashboard |
| `founder-dashboard.html` | Order KPIs, product sales analysis, customer analytics, monthly inputs, targets, trend charts, marketing, P&amp;L, and Incentive Engine - **ADMIN only** (server-enforced) | founder |
| `users.html` | Employee CRUD, roles, permissions, report tags | user-management admins |

### Creator repeat campaigns

The Creator List treats a normalized Instagram username as the creator identity across campaigns and shows one summary row per username, using the newest matching profile. Its history button beside the name opens the aggregated prior rows from `GET /api/influencers/history`. Entering a previously saved profile marks `previously_worked` as Yes but still submits a new `influencers` row, so the new row gets its own approval, Approach, Negotiation, Execution, Payment, and follow-up history. Existing Supabase projects must have `backend/sql/allow_repeat_influencer_campaigns.sql.tmp` applied manually to remove the old unique username index; the application does not apply this migration.

### Creator profile/work split rollout

`backend/sql/creator_profiles_and_works.sql` creates normalized `creator_profiles` plus one `creator_works` row per existing campaign-shaped `influencers` row. It preserves the entire source row in each work payload, keeps the original row ID as `legacy_influencer_id`, and backfills follow-up ownership to the deduplicated profile. New profile creation does not create a campaign. New work creation uses the transactional `create_creator_work` RPC, which creates a linked legacy workflow row so existing stage forms, file checks, and Founder Approval continue to work. An `influencers` update trigger mirrors that row into its linked work record. New profile-level follow-ups use `influencer_followups.creator_profile_id`; legacy follow-ups remain linked through `influencer_id`. Do not drop or rewrite `influencers` during rollout: workflow stage endpoints still use it as a compatibility store. Applied to the configured GLASAFE Supabase project on 2026-11-05. Read-only verification found 124 normalized profiles from 167 legacy campaign rows, all 167 linked one-to-one to works, no unlinked legacy rows, and all 124 profiles marked `previously_worked`. The existing database had no follow-up rows to backfill. The backfilled work-title separator was repaired and verified. The SQL is not applied by code or deployment.

`backend/sql/creator_founder_decision_workflow.sql` is a separate additive Supabase rollout migration for first-quote and employee-counter decisions. It adds the fields read by the Founder Decision Dashboard and updates the legacy-to-work synchronization trigger so a newly saved Approach enters the Founder queue. Admins can accept the quote, send a counter-offer, or reject the work. Employees with Negotiation access can record creator acceptance or submit a counter-offer; counters return to the Founder queue and acceptance marks Negotiation complete so Execution can proceed. Applied to the configured GLASAFE Supabase project on 2026-11-05.

## How to run & test

From `backend/`:
- `npm start` -> `node server.js` (Express 5, `PORT` env, default 5000)
- `npm test` -> `node --test test/*.test.js` (Node's built-in test runner)
- `node scripts/test-founder-ui.js` -> safe jsdom Founder Dashboard cancellation-breakdown harness (no network/DB access)
- `node scripts/test-chat-notify.js` -> safe jsdom chat-notification harness (no network/DB access)
- `npm run sync` -> `node scripts/sync.js` (manual CSV/courier sync)
- `node scripts/fetch-shopify.js --mode=custom --start=YYYY-MM-DD --end=YYYY-MM-DD --query-field=created_at` -> bounded historical Shopify order backfill using creation-date filters and the normal Shopify/master/report-facts path
- `node scripts/refresh-report-facts.js [--from YYYY-MM] [--to YYYY-MM]` -> month-wise live-DB backfill for `report_order_facts` (deliberate operational script; chunks refresh RPC calls to stay under statement timeouts)
- `node scripts/remap-shadowfax-statuses.js` -> read-only preview of stored Shadowfax status remaps; add `--apply` to update changed Shadowfax rows and refresh affected master orders, or `--apply --refresh-master` to retry master refresh after a prior partial run

`.env` resolution: `backend/.env` if present, else repo-root `.env` (see `server.js` top).

**Manual harness safety** (`backend/scripts/`, not part of `npm test`):
- `test-work-ui.js`, `test-chat-notify.js` - **safe**: jsdom-only, `fetch`/socket fully stubbed, no network/DB access.
- `test-reports.js`, `test-workspace-save.js` - **hit the live Supabase DB** (insert synthetic rows, then clean up). Run only deliberately, never as a routine check.
- `refresh-report-facts.js` - **hits the live Supabase DB** and can run for several minutes on a full backfill. Use only when explicitly backfilling `report_order_facts`.
- `remap-shadowfax-statuses.js` - reads all stored Shadowfax rows by default; `--apply` writes changed `final_status` / `status_is_mapped` values and calls `update_master_orders` for affected orders. Preview first; `--refresh-master` retries after a prior partial master refresh.

## Deployment (Render)

- Single Render web service. Start command `node server.js` from `backend/`. `PORT` is injected by Render.
- **All deploy config (build/start command, root dir, env vars) lives only in the Render dashboard** - nothing in this repo describes it.
- **Pushing to `origin/main` auto-deploys.** Commit locally; pushing is always an explicit human decision, never done automatically by an agent.
- Supabase runs a `pg_cron` job that HTTP-POSTs to `POST /api/internal/sync-shopify-customers` (guarded by `requireCronAuth` / Bearer `CRON_SECRET`) at the Render URL every 12h.
- Uniware's reference cron calls `POST /api/internal/sync-uniware` every 10 minutes with the same `requireCronAuth` / Bearer `CRON_SECRET` guard; see `docs/UNIWARE_SYNC.md` for setup and assumptions.
- **Status check before assuming this is live:** on 2026-11-04, the authenticated NDR workspace was
  available at `glasafe-ops-ofd-ndr-rto.onrender.com`; the alternate `glasafe-ops-2.onrender.com`
  returned `x-render-routing: no-server`. Recheck the verified workspace host before deployment claims.

## Database (Supabase)

Postgres, accessed via the service-role key (`@supabase/supabase-js`). Key tables: `employee_users`, `master_orders`, `order_journey_logs`, `order_logs`, `abc_leads`, `kwikengage`, `kwikengage_agent_assignments`, `report_order_facts`, `daily_agent_team_assignments`, `founder_dashboard_targets`, `founder_monthly_inputs`, `founder_product_monthly_cache`, `incentive_engine_settings`, `deleted_journey_events`, `shopify`, `shopify_customers`, `uniware_orders`, `uniware_order_items`, `uniware_shipments`, `uniware_order_events`, `uniware_sync_runs`, `delhivery`, `shadowfax`, `shadowfax_status_observations`, `shiprocket`, `chat_messages`, `chat_conversations`, `chat_conversation_members`, `chat_completed_tasks`, `chat_hidden_conversations`. Shadowfax schema and courier-priority SQL were applied to GLASAFE Supabase on 2026-11-04; keep `backend/sql/create_shadowfax_tables.sql` and the courier RPC definitions aligned with live state.

RPCs (defined in `backend/sql/`, called via `.rpc()`): `get_workspace_orders_paginated`, `get_abc_workspace_orders_paginated`, `save_abc_workspace_case`, `delete_abc_workspace_case`, `get_cod_confirmation_orders_paginated`, `get_ops_workspace_orders_paginated`, `save_workspace_case`, `get_cs_workspace_orders_paginated_v2`, `save_cs_workspace_case`, `record_manual_rto_transition`, `delete_workspace_action`, `update_master_orders`, `update_order_journey_logs`, `update_shopify_customers_last_order_date`, `refresh_report_order_facts`, `get_team_performance_dashboard_v2`, `get_report_summary`, `get_agent_performance_report`, `get_recent_transitions_report`, `get_operations_report`, `get_cod_team_report_v2`, `get_abc_team_report`, `get_ops_team_report`, `get_ofd_ndr_rto_report`, `get_founder_orders_dashboard`, `get_founder_products_dashboard`, `get_founder_customers_dashboard`, `get_founder_pnl_dashboard`, `save_founder_orders_targets`, `get_daily_ndr_work_report`, `get_repeat_customers_paginated`, `save_repeat_customer_case`, `delete_repeat_customer_case`, `complete_chat_task`, `acknowledge_chat_task`, `get_chat_unread_counts`, `send_chat_message`, `delete_influencer_with_followups`.

> **HAZARD:** `backend/sql/*.sql` is applied **manually** in the Supabase SQL editor - there is no migration runner. Editing a `.sql` file in this repo does **not** change the database. Any RPC/schema change requires running the updated file in the Supabase SQL editor as a separate step, and keeping the file and the deployed function in sync.

Creator rollout: review the target project, then apply `backend/sql/create_influencer_tables.sql` **once** in the Supabase SQL editor (it creates exactly two tables and five service-role-only RPCs). Do not re-run it if the tables already exist; an existing schema needs a separately reviewed compatibility migration. The authenticated Express API exposes `GET/POST /api/influencers`, `GET/POST /api/influencers/:id/followups`, `PATCH /api/influencers/:id/metrics`, founder-only `GET /api/influencers/metrics`, and protected quotation-decision availability/update endpoints. Browser roles have no direct table/RPC access. Creator writes require a trusted same-site or configured-frontend Origin/Referer, and optional assignees must be active staff. Creator follow-up date/time inputs are labeled IST and converted to UTC instants before saving. There is no live schema change just from merging the code.

Local configured project status (2026-10-24): its older, empty discussion schema was repaired with an explicitly approved one-off transaction. Service-role REST reads of the two current tables and both listing RPCs succeeded, and the create RPC appears in the REST schema. Do not apply the fresh-install creator SQL to this project again.

Creator metrics rollout (prepared 2026-10-26): the existing project still needs the separate, ignored `backend/sql/add_creator_metrics.sql.tmp` applied manually with explicit authorization. It adds nullable actual spend and current running-ad counts to each profile, updates creator save/list RPCs, and adds an aggregate metrics RPC. Existing creators remain untracked until staff enter actual values with Update totals; the Founder Dashboard shows "Not fully tracked" until all profiles have values. A read-only availability route hides the new creator inputs and Update totals action until the RPC exists, so the existing creator-save flow stays usable before SQL application. Once active, new creator forms require both values, including explicit zeroes where appropriate. Do not infer spending from quotes or ads from follow-up status.

Creator quotation-decision rollout (prepared 2026-10-26): the existing project also needs the separate, ignored `backend/sql/add_creator_quotation_status.sql.tmp` applied manually with explicit authorization. It adds nullable `quotation_status` (`accepted`, `negotiating`, or `declined`) and `quotation_status_updated_at` fields to creator profiles. The Founder Dashboard shows Accepted, Negotiate (Pending), and Creators List tabs; declined decisions remain visible in Creators List. Its decision actions are hidden until the read-only availability route confirms the new fields. A follow-up's `pending`/`completed` status records follow-up progress and must not be used as a commercial quotation decision.

Creator negotiation-history rollout (prepared 2026-10-27): `backend/sql/add_creator_negotiation_history.sql.tmp` must be applied manually with explicit authorization before team negotiation actions are available. It adds JSONB `price_history` plus `final_price` and `finalized_at` to follow-ups, and makes the quotation-status fields available if absent. Founders append offers to the same active follow-up; the Team Dashboard can accept at that founder price, decline, or enter a creator counter-offer. The history uses `{ party: "Creator" | "Founder", amount, at }` entries and is never overwritten. If an existing `price_history` column is not `jsonb`, the SQL intentionally stops rather than converting or losing live data.

Creator accepted-details rollout (prepared 2026-10-27): `backend/sql/add_creator_accepted_details.sql.tmp` must be applied manually before Team Accepted can save the later-fill `active_ad_link`, `active_domain`, `active_language`, and `active_time` fields. Founder Accepted displays those saved values read-only; Team Accepted provides the editable inputs and Save action. The availability route keeps the inputs disabled and existing creator flows usable until the additive columns exist.

Creator team-dashboard tabs (prepared 2026-10-27): the Team Dashboard inside `influencer-followup.html` has Social Team Dashboard and Performance Team Dashboard tabs. Both tabs render the same shared partnership table with Accepted, Negotiate (Pending), and Status(Creators) views; the rows are filtered to the active `SOCIAL` or `MARKETING` team. The creator directory/form is shared between both tabs and uses the same API/data path, while accepted campaign fields remain editable for later completion. Creator saves are tagged with the active team and persisted as uppercase `SOCIAL` or `MARKETING` for compatibility, Team list requests are filtered by `?team=social` or `?team=marketing`, and Founders Dashboard uses the unfiltered list. Apply `backend/sql/add_creator_team.sql.tmp` manually before using the split with live data; it defaults existing creators to `SOCIAL`. Founders Dashboard remains a separate workspace tab.

Creator manager contacts rollout (prepared 2026-10-28): `backend/sql/add_creator_manager_contacts.sql.tmp` adds nullable `manager_contact_number` and `manager_email` columns to `public.influencers` and updates the create RPC. The Express normalizer and Add Creator form now carry these values, but the migration must be applied manually before they persist in Supabase. Existing creator records remain valid with null manager details.

Creator Approach communication uploads (prepared 2026-10-30): the Approach form accepts multiple screenshots or supporting files through one picker/drop zone. `PATCH /api/influencers/:id/approach` stores the files in the existing private creator contract bucket and saves bounded metadata in `approach_communication_files`; `GET /api/influencers/:id/approach-communication/:fileId` issues a creator-scoped short-lived signed URL. Apply `backend/sql/add_creator_approach_communication_files.sql.tmp` manually before using the upload; the agent did not execute SQL. The Payment form reuses the saved Execution contract path and uploads only the invoice.

Creator deletion rollout (prepared 2026-10-26): signed-in users can delete a creator from Creator Information or Partnership Dashboard's Creators List after confirmation. It calls `DELETE /api/influencers/:id`, which uses `backend/sql/delete_influencer_with_followups.sql` to remove the profile and all follow-up history atomically. Apply that SQL manually to the configured project before using the action; until then the API reports creator storage is not ready.

Instagram Creator Access rollout: before deploying code that selects the new employee field, review `public.employee_users` and manually apply `alter table public.employee_users add column instagram_creator_access boolean not null default false;` once in the Supabase SQL editor. Then grant the named staff access in User Management. This flag controls both creator POST routes; GETs remain available to signed-in staff. Unlike the older permission flags, ADMIN does not inherit Instagram Creator Access automatically. Do not re-run the one-time ALTER after it succeeds.

Uniware tables are manually applied using the five `create_uniware_*.sql` files. Its cron setup is reference-only in `backend/sql/uniware_sync_cron.sql` and reads `CRON_SECRET` from Supabase Vault.

## Auth model

Instagram Creator permissions are split into `employee_users.instagram_creator_view_access` and `employee_users.instagram_creator_edit_access`, plus independent `instagram_creator_decision_access`, `instagram_creator_approach_access`, `instagram_creator_negotiation_access`, `instagram_creator_execution_access`, and `instagram_creator_payment_access` fields. View Access gates the Creator page and read routes; Edit Access gates profile/follow-up writes and Add Creator, which has no separate permission and requires View + Edit. Each workflow-stage write is protected by its matching stage field; the UI opens completed stages read-only when the user can view but not edit that stage. The legacy `instagram_creator_access` field remains a compatibility fallback during rollout. ADMIN users retain Creator page visibility, while Creator Edit and stage access remain explicit.

Custom JWT in an httpOnly **session** cookie (`glasafe_auth`: no Expires, so closing the browser ends the login; the JWT's own 12h `exp` is the absolute cap), verified per-request. `frontend/js/session-guard.js` is a compatibility no-op on protected pages; reloading keeps the session, while the server redirects missing or invalid page sessions to login. `login.html` returns to `next` only if it is a bare `/<page>.html` path. Users live in `employee_users` (bcrypt-hashed passwords). Roles include `ADMIN` and `NON_ADMIN`, with granular workspace, report, upload, and user-management access flags. Instagram Creator Access is an explicit employee flag, including for ADMIN; the Instagram navigation link and page are available to ADMIN users or users with this flag. Non-admin users with the flag use the exclusive creator-only page mode, while ADMIN users retain all pages and existing permission flags. Creator listing remains authenticated and readable to signed-in staff. Pages are additionally gated server-side by `requirePageAuth` and per-page permission checks; Founder Dashboard uses `requirePageFounderDashboardAccess`. The `requireCronAuth` (Bearer `CRON_SECRET`) middleware guards the internal Shopify-customer-sync and Uniware cron endpoints.

## Environment variables

Payment AD Rights invoices use `influencers.payment_ad_rights_invoices` JSONB (default `[]`) and the dedicated private Storage bucket `creator-ad-rights-invoices` (override: `CREATOR_AD_RIGHTS_BUCKET`), accepting any format up to 20 MB. `PATCH /api/influencers/:id/payment` accepts per-entry invoice files; `GET /api/influencers/:id/ad-rights-invoices/:entryId` authorizes a saved entry before issuing a signed URL. The existing `payment_ad_rights` amount string remains supported; invoice metadata and amounts are updated together. The user manually added the JSONB column. The dedicated bucket was created with approval on 2026-10-31 because the existing general-file bucket is public and restricts MIME types.

Required: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`.
Also used: `PORT`, `NODE_ENV`, `FRONTEND_URL` (enables cross-origin cookie mode), `CRON_SECRET`, `SHOPIFY_STORE`, `SHOPIFY_ACCESS_TOKEN`, `SHOPIFY_API_VERSION`, `CHAT_ATTACHMENT_BUCKET`, `UNIWARE_BASE_URL`, `UNIWARE_USERNAME`, `UNIWARE_PASSWORD`, optional `UNIWARE_CLIENT_ID`, `UNIWARE_SYNC_LOOKBACK_MINUTES`, `UNIWARE_FETCH_CONCURRENCY`, and backfill-only `UNIWARE_BACKFILL_FROM_DATE`, plus optional batch/backfill tuning vars (`SHOPIFY_CUSTOMER_*`, `SHOPIFY_BACKFILL_*`, `MASTER_UPDATE_*`, `REPORT_REFRESH_BATCH_SIZE`). See `backend/.env.example` for the full template. Production values live only in the Render dashboard; the local root `.env` holds a working subset for local dev.

## Data ingestion

CSV uploads (via `POST /api/upload`, multer -> `backend/csv/uploads/`, gitignored) for Delhivery, Shadowfax, Shiprocket, ABC leads, Kwikengage (ticket-level CSAT plus assignment-level agent history), and Ozontel (call summary + agent login) are parsed by the spawned `backend/scripts/sync.js`, deduped by source-specific keys, upserted into per-source tables, then merged into `master_orders` via the `update_master_orders` RPC. Shadowfax daily delta rows upsert by AWB and match orders by Client Order ID; the merge priority is Delhivery > Shadowfax > Shiprocket. Unmapped Shadowfax status combinations are retained in `shadowfax_status_observations` and reviewed from the upload portal. The Shadowfax tables/function are defined in `backend/sql/create_shadowfax_tables.sql`; the founder shipping-cost column and courier-priority RPCs are defined in their corresponding SQL files. These changes were applied to the GLASAFE Supabase project on 2026-11-04. Courier refresh RPCs are executable only by `service_role`. Shopify orders/customers sync via GraphQL scripts triggered from the upload portal or cron. Uniware order sync is read-only toward Uniware; `POST /api/internal/sync-uniware` is CRON_SECRET-gated and `POST /api/sync-uniware` is authenticated/upload-access-gated. Both share an in-process overlap lock and a defensive 20-minute `uniware_sync_runs` check. `services/courierStatus.js` normalizes raw courier statuses into: In Transit -> OFD (Out For Delivery) -> DELIVERED, or exception paths NDR *n* (numbered by attempt) and RTO / RTO In Transit.

## Collaborative development & branching strategy

**Team members:** Abhra, Anwesh. Each person works on separate feature branches to avoid conflicts; merges happen via pull requests to `main`.

### Branch naming and lifecycle

Use kebab-case branch names following this pattern:
- `abhra/<feature-name>` - for Abhra's work
- `anwesh/<feature-name>` - for Anwesh's work

Examples: `abhra/founder-dashboard-bottles`, `anwesh/chat-improvements`

### Workflow - how to avoid conflicts

**1. Create and switch to your branch (once per feature):**
```bash
git checkout -b abhra/your-feature-name
```

**2. Keep your branch in sync with main (do this regularly, at least daily):**
```bash
# Fetch latest main from GitHub
git fetch origin main

# Rebase your work on top of the latest main
git rebase origin/main

# If there are conflicts (rare if you coordinate), git will pause and tell you which files
# Fix conflicts in your editor, then:
git add .
git rebase --continue
```

Rebasing keeps history linear and prevents messy merge commits.

**3. When your feature is done, push and ask for a merge review:**
```bash
git push origin abhra/your-feature-name
```

Then create a pull request on GitHub for review before merging to `main`.

**4. After merge, delete your local branch:**
```bash
git branch -d abhra/your-feature-name
```

### How to avoid conflicts in the first place

Conflicts happen when two people edit the same lines in the same file. Follow these rules:

| Area | Abhra | Anwesh |
|------|-------|--------|
| **Founder Dashboard** | Lead changes to products/bottles categorization, founder-facing metrics | Lead changes to orders/COD/payment workflows |
| **Chat features** | Attachments, task metadata, group notifications | Message UI, conversation features, presence |
| **Backend services** | `founderMetrics.js`, `reportEngine.js` | `chatCore.js`, `chatConversations.js`, `socket.js` |
| **Pages** | `founder-dashboard.html` | `work.html`, `chat.html`, `chat-notify.js` |

If you need to edit the same file (e.g., `backend/server.js`):
- Coordinate with the other person via chat BEFORE you start
- Keep your changes in separate, non-overlapping line ranges (e.g., different route groups)
- One person finishes and merges first, then the other rebases on top

### Example workflow

**Abhra's workflow:**
```bash
# Start a new feature
git checkout -b abhra/add-product-filtering
# ... make your changes, commit regularly ...
git add .
git commit -m "Add product filtering to founder dashboard"

# Before submitting, sync with main (daily or weekly)
git fetch origin main
git rebase origin/main

# Push and open a PR
git push origin abhra/add-product-filtering
# Open PR on GitHub: "Add product filtering to founder dashboard"

# After your PR is merged, clean up
git checkout main
git pull origin main
git branch -d abhra/add-product-filtering
```

**Anwesh's workflow (at the same time):**
```bash
# Start a different feature
git checkout -b anwesh/improve-chat-notifications
# ... make your changes, commit regularly ...

# Sync with main (won't have conflicts because you edited different files)
git fetch origin main
git rebase origin/main

# Push and open a PR
git push origin anwesh/improve-chat-notifications
```

### Conflict resolution (if it happens)

If you get a rebase conflict:
```bash
# Git stops and shows which files have conflicts
# Open each file and look for markers like:
# <<<<<<< HEAD
# your change
# =======
# their change
# >>>>>>> branch-name

# Edit the file to keep what you want (or both, if compatible)
# Then:
git add .
git rebase --continue
```

### Pull requests before merging

**Never merge directly to `main`.** Always:
1. Push your branch: `git push origin abhra/your-feature`
2. Open a PR on GitHub
3. Wait for the other person to review
4. Merge via GitHub's "Squash and merge" button

This keeps history clean and gives a chance to catch issues.

### Remember

- **Commit often** (multiple small commits are better than one giant commit)
- **Rebase regularly** (sync with main at least daily to catch conflicts early)
- **Communicate** (tell the other person what files you're touching)
- **Never push to main** (only via merged PRs)

## Deploy invariants - do NOT change without explicit confirmation

- `backend/` is the app root Render deploys: `npm install` + `node server.js` run from there. Do not move `server.js`, `package.json`, or restructure `backend/` relative to the repo root.
- `frontend/` must stay a sibling of `backend/` (`FRONTEND_DIR = path.join(__dirname, "..", "frontend")` in `server.js`).
- Frontend HTML filenames are hardcoded in per-page routes in `server.js` - do not rename or move any `frontend/*.html` file without updating every route/redirect/nav-link reference.
- API route paths are relied on externally (Supabase `pg_cron` calls `/api/internal/sync-shopify-customers` on the Render host) - do not change route paths casually.
- Keep `module.exports = app` and the `require.main === module` listen guard (tests depend on it).
- Do not rename the `glasafe_auth` cookie or change the JWT scheme without a coordinated rollout.
- **Never `git push`** as part of routine work - it auto-deploys to Render. Only the user pushes.

## Conventions

- All frontend->backend calls are same-origin relative paths via `window.apiFetch` / `PremiumUX.apiJson` - never hardcode a host.
- Shared utilities live in `frontend/js/helpers.js` (`WorkspaceUtils`) and `frontend/js/premium-ux.js` (`PremiumUX`). **Never copy-paste a helper into a page's inline script** - add it to the shared file and reference it.
- Inline per-page `<style>`/`<script>` blocks are the accepted status quo; do not extract them into separate files as part of unrelated work.
- Shared CSS/JS `<link>`/`<script>` tags carry a single cache-bust stamp `?v=YYYYMMDD`, bumped across **all** pages whenever a shared asset changes (the server also sends `no-store`/`no-cache` headers, so this is belt-and-braces).
- Naive DB timestamps (no timezone) are pinned to UTC on parse and rendered in IST. For report filters, treat date picker values as IST calendar dates: use inclusive dates directly for IST `date` columns, IST midnight to next-day exclusive bounds for `timestamptz` columns, and convert those bounds to UTC wall-clock `timestamp` values before comparing with naive UTC columns. Convert a naive UTC timestamp to an IST date with `((value AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date`; avoid fixed `5 hours 30 minutes` offsets. Money renders via `en-IN` locale formatting.
- The date/time column inventory, data-flow map, tested July 2026 boundary example, and affected reporting SQL are documented in `docs/TIMEZONES_AND_DATE_RANGES.md`; check the live column type before adding new filters because the schema contains both timestamp types and IST date dimensions.
- Keep `backend/scripts/fetch-shopify.js` and `backend/scripts/fetch-shopify-customers.js` as stable wrappers unless the server spawn paths and docs are being changed in one coordinated task.

## Worklog protocol

After completing any non-trivial task, append a dated entry to `docs/WORKLOG.md` (newest first) in this format:

```markdown
## YYYY-MM-DD - <short title>
- What: <1-2 sentences>
- Files: <key paths>
- Verification: <tests/checks run>
- Commit(s): <hash> <subject>
```

If the task changed architecture, routes, env vars, or commands, update the relevant section of this file too.
