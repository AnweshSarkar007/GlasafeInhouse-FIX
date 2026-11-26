# Glasafe Operations Portal

Glasafe's internal application for order operations, customer service, dispatch, abandoned-cart recovery, reporting, employee administration, collaboration, and Instagram creator partnerships.

This guide documents the **current repository implementation, reviewed 2026-11-11**: all 11 pages, frontend/backend workflows, business rules, APIs, data paths, and deployment. SQL files and cron definitions are not proof of the current live database configuration. Production services were not queried for this documentation review.

## Contents

- [Architecture picture](#architecture-picture)
- [Technology and repository](#technology-and-repository)
- [Page catalog](#page-catalog)
- [Shared frontend workflow](#shared-frontend-workflow)
- [Authentication and permissions](#authentication-and-permissions)
- [1. Login](#1-login)
- [2. Upload portal](#2-upload-portal)
- [3. Delivery workspace: NDR, OFD, RTO](#3-delivery-workspace-ndr-ofd-rto)
- [4. OPS workspace](#4-ops-workspace)
- [5. COD confirmation](#5-cod-confirmation)
- [6. ABC and Repeat Customers](#6-abc-and-repeat-customers)
- [7. CS workspace](#7-cs-workspace)
- [8. Reports](#8-reports)
- [9. Founder Dashboard](#9-founder-dashboard)
- [10. Creator workspace](#10-creator-workspace)
- [11. User management](#11-user-management)
- [Shared chat and tasks](#shared-chat-and-tasks)
- [Backend ingestion pipeline](#backend-ingestion-pipeline)
- [Data model and SQL](#data-model-and-sql)
- [Dates, search, caches, and failures](#dates-search-caches-and-failures)
- [Setup, verification, and deployment](#setup-verification-and-deployment)
- [Documentation index](#documentation-index)

## Architecture picture

![Glasafe architecture: browser pages, shared chat, Express, Socket.IO, Supabase, ingestion, external sources and schedules](docs/architecture.png)

[Full-size PNG](docs/architecture.png) · [Editable SVG](docs/architecture.svg) · [All 164 HTTP route declarations](docs/API_ROUTES.md)

The browser loads HTML, CSS, and JavaScript from the same Express service that serves JSON APIs, CSV exports, uploads, and Socket.IO. Pages manage their own state/DOM using shared helpers. There is no React runtime or frontend compilation step.

One Node.js service runs on Render. It owns authentication, permissions, workflows, ingestion entrypoints, short-lived caches, and realtime delivery. Supabase provides Postgres tables/RPCs and Storage. The service-role key stays on the server.

Courier CSVs and Shopify orders converge on master orders, journey history, and report facts. ABC/Kwikengage/Ozontel have independent lead/report inputs. Uniware is a separate read-only OMS mirror and does not currently feed the master-order merge.

```mermaid
flowchart TB
  subgraph browser["Browser"]
    Pages["11 HTML pages + shared JS/CSS"]
    Chat["Shared chat / tasks widget"]
  end
  subgraph render["One Render / Node.js service"]
    HTTP["Express: HTML + JSON + CSV + multipart"]
    Auth["JWT cookie + active employee + permissions"]
    Domain["Workspace / creator / reporting / admin logic"]
    Realtime["Socket.IO + chat services"]
    Jobs["CSV / Shopify / Uniware entrypoints"]
  end
  subgraph supabase["Supabase"]
    DB["Postgres tables + RPCs"]
    Files["Storage + authorized signed URLs"]
    Cron["pg_cron / pg_net"]
  end
  Pages --> HTTP --> Auth --> Domain
  Chat <--> Realtime
  Chat --> HTTP
  Domain --> DB
  Domain --> Files
  Realtime --> DB
  HTTP --> Jobs
  CSV["Courier / ABC / Kwikengage / Ozontel CSV"] --> Jobs
  Shopify["Shopify GraphQL reads"] --> Jobs
  Uniware["Uniware REST reads"] --> Jobs
  Jobs --> DB
  Cron -->|"Bearer CRON_SECRET"| HTTP
```

The PNG is generated from the SVG. On Windows, regenerate it from the repository root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\docs\render-architecture.ps1
```

## Technology and repository

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Frontend | HTML, CSS, browser JavaScript | Forms, filters, charts, dialogs, state and DOM |
| Shared browser code | PremiumUX, WorkspaceUtils, chat widget | Transport, identity, navigation, formatting, collaboration |
| HTTP | Express 5 / CommonJS | Protected pages, REST, CSV, uploads, business logic |
| Realtime | Socket.IO on the same HTTP server | Messages, tasks, unread updates, presence |
| Identity | Custom JWT / bcrypt / HTTP-only cookie | Employee authentication; not Supabase Auth |
| Database | Supabase Postgres via supabase-js | Tables, transactions, reporting RPCs, triggers |
| Files | Multer + Supabase Storage | CSV intake and attachment storage |
| Integrations | Shopify GraphQL, Uniware OAuth/REST | Source reads and normalization |
| Hosting | One Render service | Starts node server.js from backend/ |

```text
backend/
  server.js                 Middleware, routes, orchestration and substantial workflow logic
  services/                 Reusable authentication, chat, creator, report and order logic
  scripts/                  Runnable import, sync, admin and verification entrypoints
  shopify/                  GraphQL, orders, customers, store-credit enrichment
  uniware/                  OAuth/REST, normalization, mirrored order sync
  sql/                      Manually applied schema, RPC, index and rollout definitions
  test/                     Node test-runner tests
frontend/
  *.html                    Eleven pages, with inline page styles/scripts
  js/premium-ux.js           API helpers, identity, navigation and shared UX
  js/helpers.js             Dates, money, escaping, debounce, sorting, history
  js/session-guard.js        Compatibility no-op
  js/chat.js                Shared chat/task widget
  css/                      Shared app/workspace/chat styles
  assets/                   Brand assets
docs/                       Architecture, route inventory, rollout guides, worklog
```

The backend is not a thin router: many workflows remain directly in server.js. Services contain reusable domain logic; scripts are runnable entrypoints; vendor internals live in their vendor folders.

## Page catalog

Repeat Customers and chat are features within the existing pages.

| Page | URL | Purpose | Capability |
| --- | --- | --- | --- |
| Login | /login.html; / also serves login | Sign-in | Public |
| Upload portal | /index.html | CSV and Shopify synchronization | Upload APIs: uploadPortalAccess |
| Delivery workspace | /work.html | NDR/OFD/RTO cases | ndrOfdRtoAccess |
| OPS | /ops-workspace.html | Punch/dispatch/import | opsWorkspaceAccess |
| COD | /cod-confirmation.html | Confirmation/RTO/retry | codWorkspaceAccess |
| ABC | /abc-workspace.html | Abandoned carts/Repeat Customers | abcWorkspaceAccess |
| CS | /cs-workspace.html | Resolution actions | csWorkspaceAccess |
| Reports | /report.html | Five current report views | Each report's capability |
| Founder Dashboard | /founder-dashboard.html | Business metrics/inputs/incentives | founderDashboardAccess |
| Creators | /influencer-followup.html | Profiles and campaigns | Creator View plus Edit/stage flags |
| Users | /users.html | Employee/access management | Employee APIs: userManagementAccess |

Exact index/report/users HTML handlers require login; their APIs enforce capabilities. A later normalized static-file guard also declares Upload permission for index aliases. Hiding a link is not authorization.

## Shared frontend workflow

Sources: [premium-ux.js](frontend/js/premium-ux.js), [helpers.js](frontend/js/helpers.js), and each page's inline script.

1. Express validates the page session and page gate.
2. Shared assets and inline page initialization load.
3. The page gets current identity through the shared helper and GET /api/auth/me.
4. Navigation, visible views and editable controls adapt to capabilities.
5. Active view/search/filters/sort/pagination become relative API query parameters.
6. Responses render cards, tables, forms and charts with loading/empty/error states.
7. Actions submit JSON or multipart data; success reloads affected state and invalidates relevant caches.
8. Logout posts to /api/auth/logout and returns to login.

window.apiFetch includes credentials. PremiumUX.apiJson returns **parsed JSON**, rejecting HTTP/application failures; it is not a fetch Response. PremiumUX also provides toasts, loading states, dialogs, navigation and per-page identity caching.

WorkspaceUtils centralizes escaping, UTC-aware parsing, IST/Indian-number formatting, debounce/search thresholds, sorting and grouped history. Shared sort preference uses localStorage key glasafe.sortDir, default oldest first.

Several workspaces abort superseded requests and compare query/sequence state to prevent old results replacing new filters. The database/API response, rather than the rendered DOM, is the authoritative saved state.

session-guard.js is intentionally a no-op. Refresh preserves a valid session; server authentication handles missing/expired sessions.

## Authentication and permissions

Sources: [authCore.js](backend/services/authCore.js), [server.js](backend/server.js), [login.html](frontend/login.html).

### Identity/session

Employees live in employee_users with bcrypt password hashes and is_active. Login normalizes email, verifies the active employee/password, issues a JWT containing the employee ID, and saves last_login_at.

The JWT expires after 12 hours. glasafe_auth is an HTTP-only browser-session cookie without a persistent expiry. Cookie Secure/SameSite behavior depends on runtime/frontend-origin configuration. Browser session restoration can preserve this cookie after restarting.

Every authenticated REST/page request verifies the JWT and reloads the employee, so activation/permission changes apply to subsequent requests. safeUser returns approved identity/capability fields without password hashes. APIs return 401 for missing/invalid sessions; pages redirect to login; permission failures generally return 403.

Socket.IO authenticates cookie/employee at connection time; it does not repeat employee/expiry verification for every event.

### Capabilities/routing

ADMIN inherits ordinary workspace/upload/report/user-management/deletion capabilities. NON_ADMIN receives explicit grants.

Creator View, Edit, Decision, Approach, Negotiation, Execution and Payment are separate flags. Edit implies View. Stage writes require View plus the matching stage flag. ADMIN inherits Creator visibility, but Edit/stage writes stay explicit. The legacy instagram_creator_access is a fallback for older row shapes; missing database permission columns still need rollout because queries select them explicitly.

Business Founder Dashboard access uses founderDashboardAccess and can be granted to NON_ADMIN. The Creator page's Founder Decision Dashboard is ADMIN-only.

A NON_ADMIN with Creator View is redirected to the Creator page by protected-page authentication, even if other permissions are set. Shared navigation uses this Creator-only mode.

Creator writes additionally validate trusted Origin/Referer. This is specific to creator writes, not global CSRF middleware for every API.

Login's next parameter accepts only a local /<page>.html path with optional query. Otherwise the first available portal is chosen. Server page gates still validate access to the destination.

## 1. Login

**File:** [frontend/login.html](frontend/login.html)

**Frontend:** Email/password fields, show-password toggle, required-field validation, submission loading state, inline errors/toasts. POST email/password to /api/login, then redirect to safe next or first permitted portal.

**Backend:** Load active employee, compare bcrypt hash, sign JWT, set cookie, update login timestamp. Bad credentials return 401; operational failures clear the cookie and return a server error.

| API | Purpose |
| --- | --- |
| POST /api/login | Primary login |
| POST /api/auth/login | Same handler alias |
| GET /api/auth/me | Sanitized identity/capabilities |
| POST /api/auth/logout | Clear cookie |

There is no public registration or browser-side Supabase Auth flow.

## 2. Upload portal

**File:** [frontend/index.html](frontend/index.html)

### Frontend

Each source has a CSV picker, timestamp label, timer and status panel. FormData contains csvFile, uploadType and optional historicalImport=true for courier backfills.

| uploadType | Source | Destination |
| --- | --- | --- |
| DELHIVERY_SHIPMENT | Shipment CSV | delhivery → merge |
| SHADOWFAX_SHIPMENT | Daily delta CSV | shadowfax + status observations → merge |
| SHIPROCKET_SHIPMENT | Shipment CSV | shiprocket → merge |
| ABC | Abandoned carts | abc_leads/retention matching |
| KWIKENGAGE_AGENT_REPORT | Tickets/agent assignments | kwikengage + assignment history |
| KWIKENGAGE_CSAT_REPORT | Ticket ratings | Ticket CSAT |
| OZONTEL_AGENT_CALL_SUMMARY | Calls with report Date | ozontel_agent_call_summary |
| AGENT_LOGIN_DETAILS | Login sessions/breaks | ozontel_agent_login_details |

Shopify controls offer 1/2/5-day windows and custom start/end. Results distinguish source ingestion, master update, journey processing and report-refresh outcomes where available.

The unmapped Shadowfax panel lists raw status/category combinations, counts and samples. It does not edit mappings automatically.

### Backend

Upload authorization and Multer accept the file, then POST /api/upload spawns scripts/sync.js. Source-specific parsing normalizes IDs/dates/values, deduplicates and upserts. Courier imports update matching master orders/journeys/facts; independent lead/performance imports skip that merge. Worker output markers become result summaries; relevant list/report caches are cleared.

Historical courier import updates source/master/facts but suppresses automatic journey generation. Shadowfax upserts by AWB, joins Client Order ID, and retains shipments absent from today's delta.

| API | Purpose |
| --- | --- |
| GET /api/sync-status | Source timestamps, not durable job-success records |
| GET /api/shadowfax/unmapped-statuses | Unrecognized mappings |
| POST /api/upload | CSV ingestion |
| POST /api/sync-shopify | Order worker; waits for result |
| POST /api/sync-uniware | Upload-authorized OMS API, without a dedicated current page control |

## 3. Delivery workspace: NDR, OFD, RTO

**File:** [frontend/work.html](frontend/work.html)

### Frontend workflow

Select NDR/OFD/RTO/search, filter paginated order cards, claim an unassigned case, open its details, record an intervention, save, and refresh the queue. The page preserves useful selection/scroll state after mutations. It supports payment/courier/transit-age/assignment/worked/remark/transition filters where applicable and filtered CSV.

Case inputs include CS remarks/notes, OPS remarks/notes, and RTO manual-dispatch date/courier/AWB. History groups field changes by action and shows related journey transitions. A legacy follow-up-date input is ignored by this backend because it has no master column.

### Backend rules

- NDR: status contains NDR, with no delivered or cancellation signal.
- OFD: OFD/Out for Delivery, with no delivered or cancellation signal.
- RTO: return/RTO statuses, excluding delivered signals.
- A delivery date/recognized delivered status excludes stale open NDR/OFD rows.
- Courier filtering supports All/Delhivery/Shadowfax/Shiprocket in SQL and fallback.

For save, the backend loads the live master row and requires the current employee's claim. It allowlists fields, compares against database values, rejects no-change submissions, and derives employee/action/time/queue/status/AWB audit information itself.

save_workspace_case normally writes order_logs plus master changes in one transaction, then releases the claim. The compatibility fallback inserts logs first and removes them if the guarded master update fails; it is not a database transaction.

RTO edits additionally call idempotent record_manual_rto_transition. Failure there can return journey_warning after the main save committed. Report-fact refresh is queued separately.

| API | Purpose |
| --- | --- |
| GET /api/workspace/orders | Paginated queue/stats |
| GET /api/workspace/export | Filtered CSV |
| POST /api/workspace/assign-ticket, /unassign-ticket | Claim/release |
| GET /api/workspace/logs/:orderId | Audit/journey history |
| POST /api/workspace/save | Validated save |
| DELETE /api/workspace/actions/:actionId | Audited history removal |

History deletion needs Remark Delete access, valid order/action identifiers and a reason of at least eight characters. SQL archives deleted content, records transition suppression, removes selected action/journey rows, and rebuilds affected current values from retained history.

**Data/RPCs:** master_orders, order_logs, order_journey_logs, remark_deletion_audit, deleted_journey_events; get_workspace_orders_paginated, save_workspace_case, record_manual_rto_transition, delete_workspace_action.

## 4. OPS workspace

**File:** [frontend/ops-workspace.html](frontend/ops-workspace.html)

### Frontend

Search/filter by date, fulfillment/financial/payment/courier status, AWB presence, cancellation and operational marks. The page displays summary/filter options, cards, selected details and mark history. Select cards for claim/release or bulk PUNCH, QUICK_DISPATCH and CANCEL_SHOPIFY actions. Remarks/notes and CSV import/export are separate actions.

### Backend

Listing prefers get_ops_workspace_orders_paginated, with route-owned fallback logic. Non-admin agents need their OPS claim to set marks; bulk handlers implement an admin override. Clearing Punch/Dispatch normally checks the employee who set the mark. Successful set/remark saves stamp actor/time and release assignment.

Bulk actions accept at most 1,000 IDs. Manual cancellation writes local cancelled_manually_at_shopify fields; it does not call Shopify cancellation. Dispatch marks similarly record portal state rather than create courier shipments.

Import accepts at most 1,000 rows, normalizes IDs/header aliases, and matches agent names to active employees. Valid states are PUNCHED/NOT PUNCHED and DISPATCHED/NOT DISPATCHED. Bad names/statuses fail validation; missing orders/no-op rows are skipped/reported. Per-order patches merge and write in 200-row batches, followed by report refresh. The full import is not one transaction.

| API | Purpose |
| --- | --- |
| GET /api/ops-workspace/orders, /export | Listing/CSV |
| GET /api/ops-workspace/import-template | CSV template |
| POST /api/ops-workspace/import | Validated import |
| POST /api/ops-workspace/bulk-action | Set/clear marks |
| POST /api/ops-workspace/assign-ticket, /unassign-ticket | OPS claim/release |
| POST /api/ops-workspace/remark | Remarks/notes |

**Data:** master_orders ops/punch/quick_dispatch/manual-cancel fields, employee directory, reporting projections.

## 5. COD confirmation

**File:** [frontend/cod-confirmation.html](frontend/cod-confirmation.html)

| Mode | Default filters | Input |
| --- | --- | --- |
| Confirmation | Active, unfulfilled, COD only | COD remark/note and C2P |
| RTO conversion | COD only, all activity/fulfillment | Conversion remark/note |
| Cancelled retry | All payment/fulfillment in retry scope | Converted flag, new order ID, retry outcome |

### Frontend

Load identity, apply mode defaults, query cards/stats, claim cases and edit selected details. Date/search/payment/activity/fulfillment/remark/confirmed/sort/page-size controls rebuild queries. Bulk assignment, CSV and conditional conversion inputs follow the selected mode.

Full history calls the shared workspace history endpoint, whose NDR/OFD/RTO capability can deny a COD-only employee even though the COD page itself is accessible.

### Backend

Confirmation remarks: COD CONFIRMED, CANCELLED ON SHOPIFY, CREATED NEW ORDER, ON HOLD. RTO/retry outcomes: CONFIRM, CANCEL, ALREADY PLACED ORDER PREVIOUSLY, NO RESPONSE/DISCONNECTED, ANYTHING ELSE.

C2P Converted=YES requires New Order Created=YES/NO; YES then requires a Shopify order ID. COD CONFIRMED stamps confirmation actor/time. RTO mode saves its own conversion attribution and ignores Confirmation-only C2P fields. Retry requires Converted YES/NO; YES requires its converted Shopify order ID.

saveCodFields reads the live row, enforces the COD claim, computes changes, inserts action logs, updates master state and releases assignment. A failed master update triggers log cleanup. This compensated sequence is not the transactional delivery-workspace RPC.

| API | Purpose |
| --- | --- |
| GET /api/cod-confirmation/orders, /export | Mode-specific data/CSV |
| POST /api/cod-confirmation/assign-ticket, /unassign-ticket | Claim/release |
| POST /api/cod-confirmation/save | Confirmation/RTO conversion |
| POST /api/cod-confirmation/retry-save | Cancelled retry |
| POST /api/cod-confirmation/delete | Permission/claim-gated clearing of mode fields |

Listing uses get_cod_confirmation_orders_paginated and browser/server caches with request coalescing. Writes invalidate caches. These forms record outcomes and external order references; they do not create replacement Shopify orders.

## 6. ABC and Repeat Customers

**File:** [frontend/abc-workspace.html](frontend/abc-workspace.html)

Two tabs use separate datasets, claims and save rules.

### Abandoned carts

The ABC tab renders lead/contact/cart links, assignment, outcomes and counts. Filters include search, lead/work date basis, dates, agent, pending/done and remark.

1. Upload lead data through index.html.
2. New/unassigned leads must be older than 30 hours and have no matching Shopify purchase during their first 30 hours.
3. Match normalized email and phones, including Shopify order/billing/shipping phones. Already assigned leads remain visible/savable.
4. Claim the lead and record remark/notes/draft order.
5. CONFIRM needs at least one conversion with Shopify order ID; normalized duplicate IDs in the submission are rejected.
6. Conversion rows can carry payment method/order value. Other outcomes store no conversion rows.
7. The transactional RPC locks the lead, validates ownership, saves outcome/action/conversions and releases the claim. Listing caches are cleared.

Remarks include CONFIRM, HOLD, reason-specific cancellation, already ordered, no response and anything else. Conversion attribution does not create a Shopify order.

abc_retention_matches caches purchase matching through lead/Shopify triggers. The [retention rollout](docs/ABC_RETENTION_WINDOW_ROLLOUT.md) predates the additional cache definition in backend/sql/abc_retention_match_cache.sql; inspect both when investigating eligibility.

**APIs:** GET /api/abc/orders; POST /api/abc/assign-ticket, /unassign-ticket, /save, /delete; GET /api/abc-workspace/logs/:leadId.

**Data/RPCs:** abc_leads, abc_lead_actions, abc_converted_orders, abc_retention_matches; get_abc_workspace_orders_paginated, assign_abc_workspace_tickets, save_abc_workspace_case, delete_abc_workspace_case.

### Repeat Customers

The cohort is derived from customer/order history. The customer's most recent order must be exactly **60 IST calendar days before the reference date**, with a delivered anchor order, excluding RTO/cancelled. shopify_customers.last_order_date joins to Shopify/master; new customer purchases can change eligibility.

Separate repeat_customer assignment fields enforce claim-before-save. Outcomes:

- RECEIVED requires ORDER_PLACED/ORDER_NOT_PLACED and a reason.
- NOT_RECEIVED/HOLD requires call notes.

**APIs:** GET /api/repeat-customers/orders; POST /api/repeat-customers/assign-ticket, /unassign-ticket, /save, /delete.

**RPCs:** get_repeat_customers_paginated, save_repeat_customer_case, delete_repeat_customer_case. Deletion requires Remark Delete access.

## 7. CS workspace

**File:** [frontend/cs-workspace.html](frontend/cs-workspace.html)

The frontend provides order search, pagination, payment/action/store-credit/assignment filters, claim/release, selected details, action-specific inputs, history and CSV.

| Action | Required | Optional |
| --- | --- | --- |
| Lead Replacement | Replacement order ID | Notes |
| Warehouse Debit Note Raised | Positive amount | Notes |
| Store Credit Issued | Positive amount + approved-by | Notes |
| Refund Issued | Positive amount + approved-by | Notes |

services/csWorkspace.js is the canonical action configuration. It normalizes aliases, validates fields, rounds positive amounts to two decimals, computes changes and builds audit metadata.

The backend requires CS access/current claim, reads the live order and calls save_cs_workspace_case. The transaction writes action logs/master fields, stamps actor/time and releases assignment. Latest-action summaries compare saved action timestamps.

| API | Purpose |
| --- | --- |
| GET /api/cs-workspace/orders, /export | Listing/CSV |
| POST /api/cs-workspace/assign-ticket, /unassign-ticket | CS claim/release |
| POST /api/cs-workspace/save | Transactional action save |
| GET /api/workspace/logs/:orderId | Shared history; subject to its capability |
| DELETE /api/workspace/actions/:actionId | Audited removal |

The list RPC is get_cs_workspace_orders_paginated_v2, defined in get_cs_workspace_orders_paginated.sql. CS records a staff resolution; the handler does not itself issue money/store credit or create an external replacement.

## 8. Reports

**File:** [frontend/report.html](frontend/report.html)

The current selectable views are **COD Team, ABC Team, OPS, OFD/NDR/RTO and Team Performance**, selected by ?view=cod|abc|ops|journey|productivity. COD is the default, with fallback to the first permitted view. Incentive helper code remains mounted but the current visible Incentive Engine is on Founder Dashboard.

Date controls offer Today/Yesterday/Custom IST dates. Agent selection offers All or an active employee; the API additionally supports UNASSIGNED. Tags use exact case-insensitive comma-separated Shopify tokens, not arbitrary substrings.

### Operational report formulas

| View / endpoint / RPC | Actual rules |
| --- | --- |
| COD: GET /api/reports/cod-team → get_cod_team_report_v2 | Order-creation cohort and active employee COD/C2P tags. totalCodConfirmed counts matched COD orders without requiring a confirmation timestamp. Cancelled requires cancellation plus UNFULFILLED. netDelivered = cohort − cancelled, including RTO/open. RTO% = RTO / (cohort − cancelled). C2P is separate and can currently be prepaid. |
| ABC: GET /api/reports/abc-team → get_abc_team_report_v2 | Tagged creation cohort split COD/other payments. Delivered-only net orders/value. COD/prepaid/combined RTO% divides RTO by the original cohort, including cancellations. Values sum report_order_facts.order_total. |
| OPS: GET /api/reports/ops-team → get_ops_team_report | order_date_ist cohort. Net excludes cancelled; punched requires punched_at. Pickup within “24h/48h” uses calendar-day gap ≤1/≤2, not elapsed hours. Percent numerators/denominators exclude Sunday punch dates. |
| Journey: GET /api/reports/ofd-ndr-rto → get_ofd_ndr_rto_report | First-recorded-OFD-date cohort. Outcome precedence: journey Delivered → RTO → recorded NDR → Current OFD. Outcome percentages use the full cohort. OFD→RTO can include subsequently delivered orders with RTO history. NDR→RTO divides orders with both histories by orders with NDR history. Details cap at 500; summaries/trends cover all rows. |
| Productivity: GET /api/team-performance/dashboard → get_team_performance_dashboard_v2 | Assignments + order facts + calls/login + tickets/ratings. UI stacks Dispatch OPS, OFD/NDR/RTO, ABC and merged CS & COD; SQL retains separate CS/COD teams. |

Percentages above multiply ratios by 100. Denominators differ between reports; matching labels do not guarantee matching populations.

### Team Performance

Single-day selection enables add/remove/move team controls; ranges are read-only in the UI. The latest assignment dated on/before range end determines team membership for the whole report period; metrics are not split by assignment tenure.

- Inbound answer% = answered / (answered + abandoned).
- Outbound answer% = answered / total outbound.
- Productive time sums complete positive-duration login sessions starting in range for qualifying states: idle/calling/busy/acw/aux/meetingreview, or pause with meetingreview break. Sessions are not clipped at period boundaries.
- FRT averages qualifying WhatsApp first-response seconds.
- Average rating uses qualifying ratings; CSAT% uses distinct rated tickets with rating ≥4 divided by distinct rated tickets.
- Several team metrics average agent-level results, rather than pooling every raw event.
- Print/Save as PDF is available.

POST/PATCH/DELETE /api/team-performance/assignments[/:id] requires Team Performance or Founder Dashboard access. Normal POST can update the latest assignment; preserve_history=true limits matching to the exact assignment date. This assignment domain is separate from ticket claims/creator assignments.

Ozontel login import can extend a qualifying stored source row before reporting; there is no independent productive-time adjustment ledger.

### Additional report APIs

GET /api/reports/agents provides authorized selectors. operations-summary, agent-performance, recent-transitions and operations remain mounted APIs but are not extra selectable report views. Their RPCs use facts/action/journey history.

GET /api/reports/ndr-work-export uses get_daily_ndr_work_report: **IST save/work date**, combined notes/remarks and action-time status/AWB snapshots. Despite old fallback comments, the reviewed auxiliary report handlers return RPC errors rather than invoke the unused Node fallback computations.

Refresh bypasses/requeries applicable caches; it does not perform courier/Shopify sync or automatically rebuild report facts.

## 9. Founder Dashboard

**File:** [frontend/founder-dashboard.html](frontend/founder-dashboard.html)

Access uses founderDashboardAccess, including explicit NON_ADMIN grants. The Creator Founder queue is a separate ADMIN-only feature.

The seven current tabs are **Orders, Products, Customers, P&L, Marketing, Monthly Inputs and Incentive Engine**. URL hashes track the active tab; data loads on demand. Orders/Products/Customers share year/month-span controls with end capped at today. Charts switch daily/monthly using already-loaded data. P&L/Marketing/Inputs have independent months.

| Area | API / RPC / storage |
| --- | --- |
| Orders | GET /api/founder/orders → get_founder_orders_dashboard |
| Products | GET /api/founder/products → get_founder_products_dashboard |
| Customers | GET /api/founder/customers → get_founder_customers_dashboard; P&L supplies AOV |
| P&L | GET /api/founder/pnl → get_founder_pnl_dashboard + founderMetrics.js |
| Marketing | GET /api/founder/marketing → P&L/customer inputs + founderMetrics.js |
| Monthly inputs | GET/POST /api/founder/monthly-inputs → founder_monthly_inputs |
| Targets/history | POST /api/founder/orders/targets; GET /api/founder/orders/targets/history → founder_dashboard_targets / save_founder_orders_targets |
| Incentives | GET /api/incentive-engine/settings, /agents, /report; POST /api/incentive-engine/settings |

### Orders and targets

The cohort uses unique report_order_facts orders by order_date_ist. Payment classification prioritizes Partially Paid, then C2P/COD as original COD, then Prepaid, then Undefined.

Current implemented label semantics require care:

- Actual Cancelled excludes RTO; cancelled C2P remains cancelled.
- **The Orders SQL classifies every noncancelled, non-RTO order as DELIVERED, including unresolved/open orders.** This differs from delivered-only Product/P&L data; OPEN receives no rows under that CASE.
- Founder cod.confirmed equals the COD cohort; cod_confirmed_at does not gate it.
- Overall percentages divide by total orders.
- RPC payment-cohort delivered/RTO percentages divide by cohort minus cancellations. UI cohort cards instead divide by all cohort orders. Incentives consume the RPC COD RTO rate.
- Cancellation breakdown categories are exclusive, prefer canonical Shopify tags, normalize C2P variants, use legacy fallbacks, and finally Customer_Cancelled.
- Trends group by order creation date and show current derived outcomes, not delivery events occurring on that date.

Targets apply at range end. Delivered is higher-is-better; cancellation/RTO lower-is-better. A miss within two percentage points has intermediate warning status. New versions require an effective date later than the latest saved version.

### Products

Delivered facts exclude cancelled/RTO. Shopify SKUs expand through product_map_items:

```text
Component units = ordered quantity × mapping quantity
Allocation share = component units / all mapped delivered component units
```

Unmapped SKUs do not contribute through the inner mapping join. The UI shows top SKUs/category mix and SKU-wise/productwise views; productwise grouping combines recognized color variants while preserving size. Glass-water-bottle sizes use category bottles; see [PRODUCT_MAPPING.md](docs/PRODUCT_MAPPING.md).

Completed months persist in founder_product_monthly_cache for one day. The open month recomputes; force refresh rebuilds selected months; same-month rebuilds use a transaction advisory lock. Source mapping corrections may need deliberate cache synchronization.

### Customers

Shopify orders are deduplicated and identified by customer ID, customer-email resolution, then normalized email. Unknown identities are excluded. New/returning compares each order to the customer's first lifetime order.

One customer can count as both New and Returning when both first and repeat purchases occur in range. Segment revenue excludes cancelled/RTO. repeatRatePct is returning orders / range orders; lifetime repeat percentage uses distinct repeat customers / total customers. API AOV is overridden from P&L delivered sales/orders.

### Monthly inputs, P&L and Marketing

Monthly Inputs upserts one row per month with product cost; Google/Meta spend; Shiprocket/Delhivery/Shadowfax charges; platform/commission/apps/GoKwik costs; marketing/ABC-closing/shoot/agency/website-team costs; notes and actor/time. Blank numeric inputs become zero.

P&L uses actual delivered facts excluding raw cancelled/RTO. Sales after cancellations can include RTO. Packaging pieces use noncancelled/non-RTO orders, including open orders. Exact backend formulas:

```text
GST = Delivered Sales × 18 / 118
Basic Sales = Delivered Sales − GST
Ad Spends = Google + Meta
Shipping = Shiprocket + Delhivery + Shadowfax

Packaging = 10 × one-piece orders
          + 15 × two-piece orders
          + 15 × three-piece orders
          + 21 × four-or-more-piece orders
Unknown quantity contributes zero packaging.

Contribution = Basic Sales − Product Cost − Ad Spends − Shipping
Indirect Expenses =
  Shiprocket platform + Shopify commission/platform/apps
  + GoKwik commission/engage/engage marketing + Packaging
  + Marketing Team + ABC Closing Team + Shoot + Agency

Platform Performance = Contribution − Indirect Expenses
Final Performance = Platform Performance − Website Team Cost
Bleed on Sales % = Platform Performance / Basic Sales × 100
MER = Basic Sales / (Ad Spends + Indirect Expenses)
AOV = Delivered Sales / Delivered Orders
```

Marketing ROAS = Delivered Sales / effective ad spend; CAC = effective spend / new customers. Current-month effective spend prorates saved Google+Meta spend by elapsed day / days in month, including today; prior months use full spend. Returning customer share = returning customers / total customers. Marketing MER retains the P&L formula with saved inputs. Partial upstream failures return partial-data state.

Zero-denominator helper ratios generally return null; cards may render a dash/zero. P&L treats absent manual costs as zero. See [founderMetrics.js](backend/services/founderMetrics.js) for exact null/rounding behavior.

### Incentive Engine

Monthly settings are configurable; the following are the defaults. The report accepts 1–6 inclusive months, caps the current month at today, and takes rosters from latest team assignment as of month/range end, without tenure proration.

ABC calculates each agent independently from delivered ABC totalNetValue after removing configured GST, default 18%:

```text
GST-exclusive sales = agent delivered ABC value × 100 / (100 + GST%)
```

| Portion of one agent's GST-exclusive sales | Marginal rate |
| --- | ---: |
| First INR 350,000 | 0% |
| Above 350,000 through 750,000 | 1% |
| Above 750,000 through 1,000,000 | 2% |
| Above 1,000,000 through 1,300,000 | 3% |
| Above 1,300,000 | 5% |

Rates are progressive, not applied to the entire amount. ABC pool is the sum of individual earnings.

OPS+NDR/RTO uses Founder overall RTO / total orders. CS+COD uses Founder COD RTO / (COD orders − COD cancellations):

| RTO rate | OPS+NDR monthly pool | CS+COD rate per confirmed order |
| --- | ---: | ---: |
| ≤3% | INR 20,000 | INR 12 |
| >3%, ≤4% | INR 16,000 | INR 10 |
| >4%, ≤6% | INR 12,000 | INR 7 |
| >6%, ≤8% | INR 8,000 | INR 4 |
| >8%, ≤10% | INR 4,000 | INR 2 |
| >10% | INR 0 | INR 0 |

OPS+NDR pool divides equally among unique Dispatch OPS + OFD/NDR/RTO roster members. Legacy base/factor fields are unused by this formula.

```text
Confirmation generated = COD rate × COD Team totalCodConfirmed
Confirmation pool = generated amount × CSAT factor
Each CS+COD confirmation share = pool / unique combined roster count
Each agent C2P payout = INR 30 × that agent's tagged C2P count
Each final payout = equal confirmation share + individual C2P payout
```

CSAT factors: average rating ≥4.5 gives 100%; ≥4.2 gives 75%; ≥4.0 gives 50%; lower gives zero. Rating comes from CS team totals.average_rating, an average of agent averages. C2P is not split or CSAT-reduced; only counts belonging to the combined roster contribute. The engine reports payouts and does not transfer money.

**Existing implementation issues:** The settings POST upserts then references unrelated undefined variables, so it can report failure after persistence. The Founder Incentive loader also calls .json()/.ok on a helper's parsed-JSON result. These were identified statically, not fixed or exercised live in this documentation task. See server.js's incentive settings handler and founder-dashboard.html's incentive loader.

## 10. Creator workspace

**File:** [frontend/influencer-followup.html](frontend/influencer-followup.html)

Primary tabs: **Creator List, Work List, ADMIN-only Founder Decision Dashboard**. ADMIN initially lands on the decision dashboard; other employees land on Creator List. Work List's UI currently requires Creator Edit even though its read API requires View. Older Social/Performance/Accepted/Founder screens remain mounted but hidden by CSS; they are not current primary navigation.

### Persistence model

```text
creator_profiles                       reusable Instagram identity/contact/default handler
  ├─ influencer_followups              new entries use creator_profile_id
  └─ creator_works                     independent campaign, stage, work assignee
       ├─ creator_work_assignment_history
       └─ legacy_influencer_id → influencers
                                  Approach / Negotiation / Execution / Payment
                                  trigger mirrors data/status back into creator_works
```

Duplicate normalized usernames are rejected at profile creation. A profile does not create work. create_creator_work atomically locks the profile, creates the linked legacy row/work, snapshots the handler, inserts assignment history and updates relationship state.

Work status precedence: Rejected → Payment complete → Execution complete → Negotiation complete → Approach complete → Not started. Payment complete is based on invoice presence, not proof of financial settlement. Relationship remains Currently working while any work is nonterminal. Payment complete/cancelled/rejected are terminal. Intake Previously Worked is separate.

Profile handler changes do not rewrite existing work. Reassignment closes the current interval/opens another through a locking RPC; unchanged assignment is a no-op. Express requires active Social/Performance designations; the SQL RPC itself validates active status.

### Creator List, Work List and history

Creator List loads all profile summary pages and supports search by name/Instagram/URL, team/category and negotiated-rate ceiling. A rate ceiling matches any linked recorded accepted/negotiated rate ≤ entered value. CSV emits one row per work or a profile-only row. Summaries project fields rather than expose raw legacy work_data.

Work List initially loads 50 newest works and supports more pages. Filters cover creator/Instagram/title, stage/approval response, assignee and inclusive IST date-added range. Remaining pages load before filtering. Export fetches full work details and includes workflow and assignment history.

Details load the creator's complete work collection and overlay selected full detail, keeping counts consistent across entry points. Active count includes older open works even if the latest work finished.

History dates prefer execution_date, then execution_saved_at, then creation. Autogenerated legacy name/date titles switch to execution date; custom titles are preserved.

Profile inputs cover identity/team/default handler, contact/manager contacts, category/language/location and audience data. Performance UI corresponds to stored MARKETING; Social to SOCIAL.

### Permissions and stage sequence

View/Edit/Decision/Approach/Negotiation/Execution/Payment flags remain independent. ADMIN inherits visibility, with explicit Edit/stage writes. Completed stages can be reviewed without their writer permission. Approach/completed Negotiation reopen read-only in the UI; Execution/Payment remain editable. UI locks do not imply universal backend immutability.

```mermaid
flowchart LR
  Profile["Create profile"] --> Work["Create work"] --> Approach["Approach quotation"]
  Approach --> Negotiate["Our quotation / rounds"]
  Negotiate -->|"price ≤ 30% AND price < INR 15,000"| Team["Team accepts"]
  Negotiate -->|"price > 30% OR price ≥ INR 15,000"| Request["Explicit Founder request"]
  Request --> Founder["Approve / counter / reject"]
  Founder -->|"Counter"| Negotiate
  Founder -->|"Final approval"| Execution["Execution"]
  Team --> Execution --> Payment["Payment / invoices"]
```

### Approach and Negotiation

Approach stores concept/required links/date/channel, remarks, required communication evidence, video rows and rights. Channels include WhatsApp/Call/Email/Instagram. At least one video and supporting file are required. Server calculates:

```text
Creator Quotation = sum(video costs) + sum(months × original rights amount)
Our Quotation Limit = 30% × saved Creator Quotation
```

Both video-associated and standalone original rights lines contribute. This is 30% of the quotation, not a 30% discount. Saving Approach does not automatically request Founder review.

Handler acceptance requires price ≤ the limit AND price < INR 15,000. Exactly the limit is allowed below INR 15,000; exactly INR 15,000 requires Founder approval. Above-limit prices require explicit request/further negotiation. Quotation rounds are sequential JSONB entries with at most one accepted round and consistent accepted number/price.

Only explicit awaiting_founder_confirmation or above_closing_rate + send_request_to_anshul states enter the queue. An authorized handler can reject before negotiation completion/execution/payment with a reason. Rejected work cannot request approval again; create new work to restart.

### Founder and team responses

The ADMIN queue offers Approve quotation, Renegotiate, Reject and View details. Approval of a pending team counter writes founder_confirmed and completes Negotiation. Renegotiate saves an offer and pending team response; team acceptance completes Negotiation; a team counter returns to the Founder queue.

Legacy initial-quote/follow-up response paths remain and may wait for a team response after initial approval. Follow-up pending/completed is different from commercial quotation status.

The shared founder_decision=approved can also reflect low-value team_accepted. Attribution checks linked negotiation_decision and team_response_by/at with assignee fallback; it must not label all approved rows as Founder approvals.

Approve/counter/team-response paths condition writes on pending state and can return stale-state 409. They make multiple work/legacy writes, not one cross-record transaction.

### Execution

Requires completed accepted negotiation, saved/reused contract, products, dispatch date, product-cost snapshot and advance. Product options/current prices come from product_map_items.

```text
Browser Product Cost = sum(db_price × quantity)
Creator Cost = saved accepted_quotation_price
Company Total = Product Cost + Creator Cost + Delivery Cost
Remaining = accepted quotation − Advance
For a positive quote, Advance must be strictly below it.
```

The backend validates the submitted product-cost snapshot; it does not reprice products from the current map. It derives Creator Cost/Company Total/Remaining.

Tracking/reached date/link/execution date/delivery cost can be entered later. Saved Execution remains editable for writers, reuses the contract if no replacement is selected, and opens Payment after successful save.

Contracts accept JPG/JPEG/PNG/PDF/DOCX up to 20 MB. General files use CREATOR_CONTRACT_BUCKET, falling back to CHAT_ATTACHMENT_BUCKET.

### Payment and additional AD Rights

Requires saved Execution, its contract and an invoice, with existing files retained when omitted. Execution date is linked with a legacy fallback; terms default to advance/accepted quote percent Advance Given. Terms/unpaid-payment date are optional. Editable unpaid balance defaults to accepted quote minus advance and reuses execution_remaining.

Payment rights are separate from original Approach rights. Repeatable rate/whole-month rows use integer-cent calculations and canonical strings such as 100*12=1200;250.50*2=501. Invoice metadata uses payment_ad_rights_invoices JSONB with stable UUIDs. New rows need invoices; verified legacy rows may lack them. Files use dedicated creator-ad-rights-invoices or CREATOR_AD_RIGHTS_BUCKET, up to 20 MB each.

**Concurrency protocol:** version "1" submits baseline amounts and the complete ordered metadata array. The server checks baseline against saved values, validates retained row/file identities, and updates with exact equality/null predicates on both rights columns. Zero affected rows returns 409/reload. Saved output is checked again. Client-supplied foreign paths are not trusted.

The browser waits for fresh metadata, tracks dialog/dirty state and disables premature saves. Cleanup occurs only when safe; ambiguous writes retain uploads that may already be referenced. This compare-and-swap protects the rights pair, not every ordinary Payment field.

### API families

| Family | Paths / purpose |
| --- | --- |
| Profiles | /api/creator-profiles and /:id; profile CRUD reads/create/edit |
| Profile works/follow-ups | /api/creator-profiles/:id/works and /followups; creation/history |
| Work directory/details | GET /api/creator-works and /:id |
| Assignment | PATCH /api/creator-works/:id/assignment |
| Founder queue/decision | GET /api/creator-works/founder-decisions; PATCH /:id/founder-decision |
| Team response | PATCH /api/creator-works/:id/team-response |
| Linked stages | PATCH /api/influencers/:id/approach, /negotiation, /execution, /payment |
| Rejection/confirmation | Negotiation rejection and Founder confirmation/rejection subroutes |
| Files/products | /api/influencers/products; saved contract, communication, payment document, entry invoice routes |
| Legacy compatibility | Influencer CRUD/list/lookup/history, metrics, availability probes, accepted details, quotation status, follow-up price/CRUD |

Writes require trusted Origin/Referer and the matching capability. File endpoints validate saved references and issue five-minute signed URLs. Capability probes help optional legacy rollouts. See [API_ROUTES.md](docs/API_ROUTES.md) for every exact method/path.

Legacy compatibility handlers also support scoped follow-up add/delete and append-only Creator/Founder price history, optional accepted-ad details, actual-spend/running-ad metrics and creator deletion through delete_influencer_with_followups. These metrics are explicit recorded values, not inferred from quotes or follow-up progress. Mounted Download Forms code creates an escaped, creator-specific print preview from saved profile/stages/all follow-up pages; it does not download every attachment binary. Follow-up progress and commercial acceptance remain separate. Treat these as compatibility behavior rather than additional current top-level tabs.

## 11. User management

**File:** [frontend/users.html](frontend/users.html)

Load current identity and authorized employee directory, render pagination/access/tag summaries, and use dialogs for create/edit/password reset. Activation toggles update the row and refresh the directory.

Permissions cover every workspace/report, Upload, User Management, Remark Delete, Team Performance, Founder Dashboard and seven Creator controls. Independent tag arrays are cod_report_tags, abc_report_tags, cod_c2p_tags and cs_tags.

Backend rules: required employee name/valid unique lowercase email; canonical ADMIN/NON_ADMIN roles with legacy CS/OPS normalized to NON_ADMIN; minimum eight-character creation/reset passwords; bcrypt cost 12; Edit implies Creator View; legacy creator flag synchronized. Returned employee rows exclude password hashes.

Self-deactivation is refused. Employee updates schedule fact refresh because tags/access affect attribution. Deactivation blocks later REST/page authentication; password reset alone does not invalidate all existing JWTs.

| API | Purpose |
| --- | --- |
| GET /api/admin/employees | Directory |
| POST /api/admin/employees | Create |
| PATCH /api/admin/employees/:id | Update identity/access/tags |
| POST /api/admin/employees/:id/reset-password | Replace hash |
| POST /api/admin/employees/:id/toggle-active | Activation |

Every employee API requires userManagementAccess, even though the exact HTML handler requires only login.

## Shared chat and tasks

**Sources:** [chat.js](frontend/js/chat.js), [chatConversations.js](backend/services/chatConversations.js), [chatCore.js](backend/services/chatCore.js), [socket.js](backend/services/socket.js).

Chat is a shared protected-page widget, not a separate current chat.html page.

### Messages, groups and notifications

Identity/unread state initially polls every 45 seconds. Opening Chat loads Socket.IO; connected sockets stop polling, disconnect resumes it. Thread history is paginated and opening/reading advances a membership watermark.

Conversation IDs address direct/group threads. Membership gates reads/sends. Group creators become conversation admins; members may invite, removal requires conversation admin, and leaving updates membership. Hiding saves a timestamp without deleting messages; later messages restore visibility.

Rooms are user:<id> and conversation:<id>. Presence/connection state is process-local. REST writes mirror relevant socket broadcasts. Attachments use authenticated multipart REST, a 10 MB limit, configured Storage and five-minute signed URLs. Actual bucket privacy/MIME settings require infrastructure configuration.

Notifications distinguish focused/unfocused chat, support in-page/browser notifications, and deduplicate across tabs.

### Tasks

Tasks are personal or delegated to one recipient, never group tasks. They can link an existing master order, hold deadline/metadata and carry attachments.

```text
Delegated: assign → recipient completes → done / awaiting assigner
           → assigner acknowledges → archive

Personal: assign to self → complete → archive immediately
```

Completion/acknowledgement moves use transactional RPCs. Recipient completion does not imply assigner acknowledgement.

| Direction | Realtime events |
| --- | --- |
| Client → server | message:send, task:assign, task:complete, task:acknowledge, thread:read |
| Server → client | message:new, task:new, task:updated, unread:sync, presence:update |

REST covers directory, conversations/direct/group, membership/leave/hide, threads, unread/read positions, messages/attachments, tasks/attachments/complete/acknowledge and order search. Exact routes/guards are in [API_ROUTES.md](docs/API_ROUTES.md).

## Backend ingestion pipeline

### Courier and Shopify orders

```mermaid
flowchart LR
  CSV["Courier CSV"] --> Raw["delhivery / shadowfax / shiprocket"]
  Shopify["Shopify GraphQL"] --> Source["shopify"]
  Raw --> Merge["update_master_orders"]
  Source --> Merge
  Merge --> Master["master_orders"]
  Master --> Journey["update_order_journey_logs"]
  Master --> Facts["refresh_report_order_facts"]
  Journey --> Consumers["Workspace / reports / founder"]
  Facts --> Consumers
```

The merge begins with Shopify orders and chooses courier data with priority **Delhivery → Shadowfax → Shiprocket → Shopify fallback**. It maintains IDs, fulfillment/cancellation, payment, source timestamps, courier/AWB and canonical status.

courierStatus.js normalizes In Transit/OFD/Delivered/numbered NDR/RTO/RTO In Transit and supported fallback states. Unknown Shadowfax combinations remain reviewable.

updateMasterOrders.js handles scoped/full requests, chunking/retries, changed-order journeys and report facts. Scoped source orders can refresh facts even without changed master values. Facts failure need not undo a successful source/master import.

Shopify's shared transport handles authentication, pagination and retry. Order mapping preserves money/store-credit data. paymentMethod.js classifies partially paid first, then C2P/prepaid, COD, prepaid gateways and shipping-amount fallback. Classification does not process payments.

### Independent uploads

ABC normalizes leads/contacts/cart data and retention matches. Kwikengage retains ticket CSAT plus assignment periods, including transfers. Ozontel stores call summaries/login sessions used for productivity. These sources skip the master-order pipeline.

### Shopify customers

customerSync.js mirrors customers, enriches store credit and calls update_shopify_customers_last_order_date. Repeat Customers and Founder Customers consume this history.

POST /api/internal/sync-shopify-customers uses Bearer cron auth and returns 202 for the worker. **Current mode caveat:** a days request passes --days but can still default to all without an explicit parser/environment mode. Do not assume that parameter always bounds customer sync.

### Uniware

OAuth token caching/refresh, retry, bounded concurrency and normalization feed uniware_orders/items/shipments/events/sync_runs. Reads do not change Uniware and currently do not merge into master_orders.

POST /api/sync-uniware requires Upload access. POST /api/internal/sync-uniware uses Bearer CRON_SECRET. Both share a handler accepting optional internal sale-order orderCode and normally return 202.

An in-process flag plus a RUNNING-record check younger than 20 minutes reduce overlaps. This is not an atomic distributed lock; CLI runs bypass HTTP flags. Operator backfills require an explicit/configured start date. See [UNIWARE_SYNC.md](docs/UNIWARE_SYNC.md).

### Reporting projection

report_order_facts is a denormalized projection rather than operational truth. It includes order dates/outcomes/payment/tags/attribution and business dimensions.

Workspace/user/import changes queue or request refresh. The queue debounces/coalesces scopes. Report caches use the latest fact-refresh version where implemented. Historical refresh/backfill scripts are deliberate operator jobs; refreshing a report page is not the same operation.

## Data model and SQL

| Domain | Principal tables/objects |
| --- | --- |
| Identity | employee_users |
| Commerce | shopify, shopify_customers |
| Couriers | delhivery, shadowfax, shiprocket, shadowfax_status_observations |
| Operational state | master_orders and independent workflow claim fields |
| Audit/journey | order_logs, order_journey_logs, remark_deletion_audit, deleted_journey_events |
| ABC | abc_leads, abc_lead_actions, abc_converted_orders, abc_retention_matches |
| Reporting | report_order_facts, journey rollup, daily_agent_team_assignments |
| Performance inputs | kwikengage, kwikengage_agent_assignments, ozontel_agent_call_summary, ozontel_agent_login_details |
| Founder | product_map_items, founder_dashboard_targets, founder_monthly_inputs, founder_product_monthly_cache, incentive_engine_settings |
| Creators | creator_profiles, creator_works, creator_work_assignment_history, influencers, influencer_followups |
| Collaboration | chat_conversations, chat_conversation_members, chat_messages, chat_completed_tasks |
| Uniware | uniware_orders, uniware_order_items, uniware_shipments, uniware_order_events, uniware_sync_runs |

Current chat hiding uses membership timestamps; older chat_hidden_conversations definitions remain compatibility artifacts. Presence of a SQL file does not establish active use.

### Manual rollout contract

backend/sql has no automatic migration runner. npm start, deployment and push do not apply SQL. Do not run all SQL files alphabetically: fresh-install definitions, replacement functions and backfill/compatibility migrations have different prerequisites.

Creator dependencies include creator_profiles_and_works.sql, creator_founder_decision_workflow.sql, creator_negotiation_founder_request_only.sql, creator_work_assignment_history.sql and creator_work_assignment_indexes.sql. Some historical .sql.tmp artifacts are ignored/absent in a fresh checkout. The base creator SQL alone does not establish all current stage columns.

Inspect installed table/RPC signatures, preserve data, follow the relevant rollout, apply authorized SQL separately, then verify PostgREST visibility. Browser-role grants/service-role boundaries must be reviewed with the schema; repository docs cannot confirm today's live settings.

## Dates, search, caches, and failures

### Dates/numbers

Report pickers mean inclusive Asia/Kolkata days. Timestamp filters use >= first IST midnight and < midnight after the final day. timestamptz uses instant bounds; UTC-naive timestamp columns require UTC wall-clock bounds. IST date columns compare dates directly.

WorkspaceUtils.parseDbTimestamp treats naive timestamps as UTC, then displays IST. July 1–31, 2026 IST corresponds to UTC June 30 18:30 through July 31 18:30, excluding the final instant. See [TIMEZONES_AND_DATE_RANGES.md](docs/TIMEZONES_AND_DATE_RANGES.md).

Money displays use Indian formatting; creator exact BIGINT/NUMERIC fields may travel as strings to preserve precision. Backend validation is authoritative.

### Search

Live workspace search generally uses three characters or empty reset; submitted/Enter behavior differs by page. Multiple numeric tokens split by spaces/commas/newlines use exact IDs: ≤6 digits means order ID; longer means AWB; # is stripped. Single/non-numeric searches retain text matching. Source: [orderSearch.js](backend/services/orderSearch.js) and listing SQL.

### Cache layers

| Cache | Scope/default |
| --- | --- |
| Current identity | Per page |
| COD browser query | 15 seconds |
| ABC browser query | 1 second |
| COD/ABC server list | 10 seconds default, bounded user/query keys |
| Report/P&L server | 2 minutes, 25 entries each, facts-version-aware keys where used |
| Founder completed ranges | Up to 24 results per section in the tab; current-month ranges excluded |
| Founder product months | Persisted completed months, one-day validity |
| Presence/job flags | Process-local, not durable/shared |

Already-loaded active views can reuse page state; Founder has no universal live polling. Current ranges are not stored in its historical cache. Normal report HTTP policy may be private max-age 30 seconds; explicit refresh uses no-store. Inputs load separately from cached P&L metrics.

### Failures/consistency

401 indicates invalid session; 403 missing capability. Claim/optimistic-state conflicts commonly use 409. Some legacy validation/service failures still return 500.

A successful primary write may include a journey/report warning. Workspace/CS/ABC transactions differ from compensated COD/fallback saves and multi-batch OPS imports. Do not assume all writes share transaction guarantees.

Ambiguous file saves retain uploads that could have committed. Ordinary stage saves do not have the comprehensive concurrency protection used for Payment rights. See each service rather than treating frontend button locks as a database guarantee.

## Setup, verification, and deployment

### Local setup

Use Node/npm compatible with the committed lockfile and deployed runtime. package.json does not declare an engines constraint.

1. Obtain authorized database/application settings.
2. Create backend/.env or root .env; backend/.env wins.
3. Install/start from backend/.
4. Open http://localhost:5000/login.html, or the configured PORT.
5. Use an existing active employee.

```powershell
cd backend
npm.cmd ci
npm.cmd start
```

npm ci/start are equivalent in shells without PowerShell npm.ps1 restrictions. There is no frontend build command. No tracked backend/.env.example exists in this checkout.

Minimum configuration:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_KEY
JWT_SECRET=YOUR_SIGNING_SECRET
PORT=5000
```

| Variable/family | Purpose |
| --- | --- |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET | Required startup configuration |
| PORT, NODE_ENV | Port/runtime |
| FRONTEND_URL | Origin/CORS/cookie mode; API calls remain relative |
| CRON_SECRET | Internal Bearer auth |
| UPLOAD_DIR | CSV directory override |
| CHAT_ATTACHMENT_BUCKET | Chat/general fallback files |
| CREATOR_CONTRACT_BUCKET | Creator contracts/general invoices/evidence |
| CREATOR_AD_RIGHTS_BUCKET | Dedicated entry invoices |
| SHOPIFY_STORE, SHOPIFY_ACCESS_TOKEN, SHOPIFY_API_VERSION | Commerce reads |
| SHOPIFY_CUSTOMER_*, SHOPIFY_BACKFILL_* | Worker tuning |
| UNIWARE_BASE_URL, UNIWARE_USERNAME, UNIWARE_PASSWORD | OMS credentials |
| UNIWARE_CLIENT_ID | Default my-trusted-client |
| UNIWARE_SYNC_LOOKBACK_MINUTES | Default 15 |
| UNIWARE_FETCH_CONCURRENCY | Default 4, constrained to 3–5 |
| UNIWARE_BACKFILL_FROM_DATE | Explicit operator bound |
| ABC_ORDERS_CACHE_*, COD_ORDERS_CACHE_* | Cache TTL/limits |
| ABC_LOG_MAX_PER_MINUTE, COD_LOG_MAX_PER_MINUTE | Request-log limits |
| REPORT_FACTS_REFRESH_DEBOUNCE_MS | Default 1,500 ms |
| MASTER_UPDATE_*, REPORT_REFRESH_BATCH_SIZE | Batching |

Families above group settings; exact suffixes/defaults are defined at source reads. Never put server keys/passwords into frontend files or commits.

### Verification

Documentation checks need local link/heading checks, page/route inventory, XML/image validation and git diff --check. No app/database is required.

For code changes, use focused Node tests/safe mocked harnesses from backend/:

```powershell
node --test --test-name-pattern="work history cards use each work's execution date" test/influencerFrontend.test.js
node scripts/test-work-ui.js
node scripts/test-founder-ui.js
node scripts/test-chat-notify.js
```

npm.cmd test runs the broad suite when deliberately requested. Some creator fixtures describe retired screens. Isolated DB tests skip without INFLUENCER_PGLITE_PATH; a skip is not DB verification.

test-reports.js and test-workspace-save.js mutate live Supabase. Sync/import/backfill scripts also write data; they are not routine documentation verification.

Pre-commit hooks invoke gitleaks, knip, jscpd and osv-scanner. Missing tooling is not a passing check.

### Deployment/operations

Keep one Render service rooted at backend/, starting node server.js, with frontend/ as its sibling. Render dashboard owns build/start/runtime/environment settings. Keep module.exports and the main-module listen guard for tests.

GET /health is liveness, not proof of database/integration health. Main pushes auto-deploy; follow branch/PR workflow and push only when requested. SQL/buckets/cron/backfills are separate operations.

The historically verified workspace host is glasafe-ops-ofd-ndr-rto.onrender.com; availability was not rechecked here. Older files reference glasafe-ops-2.onrender.com, so verify a cron target before installation.

Cron calls /api/internal/sync-shopify-customers and /api/internal/sync-uniware with CRON_SECRET. Reference Uniware cadence is 10 minutes/lookback 15; customers historically every 12 hours. Installed schedules need separate verification.

Process-local locks/caches/presence assume one instance. Horizontal scaling needs shared coordination and a Socket.IO adapter.

## Documentation index

| Need | Source |
| --- | --- |
| Exact methods/paths/declaration guards | [API_ROUTES.md](docs/API_ROUTES.md) |
| Architecture image/source | [PNG](docs/architecture.png), [SVG](docs/architecture.svg), [renderer](docs/render-architecture.ps1) |
| Agent workflow/invariants | [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) |
| Durable project context | [PROJECT_BRAIN.md](PROJECT_BRAIN.md) |
| Changes | [WORKLOG.md](docs/WORKLOG.md) |
| Date semantics | [TIMEZONES_AND_DATE_RANGES.md](docs/TIMEZONES_AND_DATE_RANGES.md) |
| Product mapping | [PRODUCT_MAPPING.md](docs/PRODUCT_MAPPING.md) |
| ABC rollout | [ABC_RETENTION_WINDOW_ROLLOUT.md](docs/ABC_RETENTION_WINDOW_ROLLOUT.md) |
| COD rollout/rollback | [cod-confirmation-rollout.md](docs/cod-confirmation-rollout.md) |
| OMS integration | [UNIWARE_SYNC.md](docs/UNIWARE_SYNC.md), [DEPLOY_UNIWARE_SYNC.md](docs/DEPLOY_UNIWARE_SYNC.md) |
| Route/workflow code | [server.js](backend/server.js) |
| SQL definitions | [backend/sql](backend/sql/) |
| Dependencies | [package.json](backend/package.json), [lockfile](backend/package-lock.json) |

Current code and installed SQL are the authority when historical rollout notes conflict. Package license metadata: ISC.
