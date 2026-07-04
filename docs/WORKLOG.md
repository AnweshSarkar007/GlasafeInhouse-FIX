# Glasafe Ops Worklog

Append-only, newest entry first. Per `CLAUDE.md`'s Worklog protocol: after each completed task, add an entry in this exact shape.

```markdown
## YYYY-MM-DD - <short title>
- What: <one or two sentences>
- Files: <key paths>
- Verification: <tests/checks run>
- Commit(s): <hash> <subject>
```

---

## 2026-07-04 - Founder orders chart containment and smooth trend lines
- What: Tightened the Founder Orders trend chart renderer so lines, markers, and hover targets stay inside the plot area, while restoring smooth curves with monotone cubic spline interpolation to avoid visual overshoot. Also shortened monthly axis labels and added chart headroom so peaks do not clip the frame.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; targeted `git diff -- frontend/founder-dashboard.html` review of chart rendering changes
- Commit(s): `c74f227` `Keep founder order trend charts inside bounds`; `91c9c56` `Update founder chart fix worklog entry`

## 2026-07-04 - Founder orders month-range picker and global trend toggle
- What: Replaced the Founder Orders date presets with an instant-apply year plus consecutive-month range selector, added one global daily/monthly trend toggle for all five charts, and rewired the Orders KPI cohort percentages client-side so COD, prepaid, and partially paid rows use consistent denominators.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `npm.cmd test` from `backend/`; targeted grep cleanup for removed Orders range/apply/monthly-panel code
- Commit(s): `2d4e988` `Founder dashboard orders month range picker and trend toggle`

## 2026-07-03 - Remove Ozontel break_name fallback
- What: Dropped the legacy `break_name` compatibility path from the Ozontel import script and made the Team Performance productive-hours SQL read the real `break` column directly, including the `pause` + `MeetingReview` exception.
- Files: `backend/scripts/sync.js`, `backend/sql/get_team_performance_dashboard.sql`, `docs/WORKLOG.md`
- Verification: targeted grep for `break_name` after cleanup; planned `node --check backend/scripts/sync.js`
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Count pause MeetingReview productive time
- What: Updated the Team Performance RPC so productive hours now include `pause` rows only when the break reason is `MeetingReview`, while keeping the existing active-event logic unchanged.
- Files: `backend/sql/get_team_performance_dashboard.sql`, `docs/WORKLOG.md`
- Verification: static review of the updated SQL filter; targeted grep for the new `pause` + `MeetingReview` condition
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Remove OFD NDR to RTO output
- What: Removed the OFD / NDR / RTO `NDR to RTO` outcome block from the Team Performance view and print layout, while keeping `Total Productive Hours` and the other OFD outcome metrics.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: `node -e` inline-script compile check against `frontend/report.html`; targeted grep for OFD Team Performance labels
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Remove OFD NDR to RTO block
- What: Removed the `NDR to RTO` outcome block from the OFD / NDR / RTO Team Performance view and print layout, while keeping the per-agent `Total Productive Hours` block and the remaining OFD outcome metrics.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: `node -e` inline-script compile check against `frontend/report.html`; targeted grep check for OFD Team Performance labels
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Refine OFD productive-hours layout
- What: Reworked the OFD / NDR / RTO Team Performance layout so `Total Productive Hours` stays per-agent in its own Productivity block instead of feeling merged into the outcome summary. Kept the same `productive_seconds` source and left the other team sections unchanged.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: `node -e` inline-script compile check against `frontend/report.html`; grep confirmation that the Team Performance configs still include `productive_seconds`
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Add productive hours to team performance report
- What: Extended the Team Performance Report so ABC, COD, OFD / NDR / RTO, and DISPATCH OPS now show `Total Productive Hours` using the existing `productive_seconds` metric. Kept the CS calculation unchanged and mirrored the new column in both the on-screen table and print/PDF layout.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: `node -e` inline-script compile check against `frontend/report.html`; grep confirmation that `productive_seconds` and `Total Productive Hours` are wired into all five Team Performance configs
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Complete backend scripts and services catalog in CLAUDE
- What: Expanded `CLAUDE.md` so every current file in `backend/scripts/` and `backend/services/` now has a stated purpose and folder rationale. Kept the change docs-only: no renames, no file moves, no runtime behavior changes.
- Files: `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `rg --files backend/scripts backend/services`; manual coverage check against the `Backend file meaning` tables; `git diff --check`
- Commit(s): (pending commit in this working tree)

## 2026-07-03 - Semantic Shopify naming and folder cleanup
- What: Renamed and regrouped the Shopify integration so folder names explain ownership: transport in `client/`, store-credit logic in `storeCredit/`, flow-specific sync code in `orders/` and `customers/`, and shared helpers in `shared/`. Kept `backend/scripts/fetch-shopify*.js` as stable wrappers for `server.js` and operators, and expanded `CLAUDE.md` so each backend JS file has a stated purpose and folder rationale.
- Files: `backend/shopify/client/graphqlClient.js`, `backend/shopify/storeCredit/storeCreditService.js`, `backend/shopify/orders/orderSync.js`, `backend/shopify/customers/customerSync.js`, `backend/shopify/shared/syncConfig.js`, `backend/shopify/shared/money.js`, `backend/scripts/fetch-shopify.js`, `backend/scripts/fetch-shopify-customers.js`, `backend/test/shopifyCustomers.test.js`, `backend/test/shopifyOrders.test.js`, `CLAUDE.md`
- Verification: `node --check backend/shopify/client/graphqlClient.js`; `node --check backend/shopify/storeCredit/storeCreditService.js`; `node --check backend/shopify/orders/orderSync.js`; `node --check backend/shopify/customers/customerSync.js`; `node --check backend/shopify/shared/syncConfig.js`; `node --check backend/shopify/shared/money.js`; `node --check backend/scripts/fetch-shopify.js`; `node --check backend/scripts/fetch-shopify-customers.js`; `npm.cmd test` from `backend/`; grep checks for removed old Shopify paths
- Commit(s): `ccf7e3e` `Refine Shopify file naming and folder allocation`

## 2026-07-03 - Shopify sync module extraction
- What: Reorganized Shopify sync code into `backend/shopify/` modules so the order and customer sync internals are separated from the CLI wrappers. Kept the existing `backend/scripts/fetch-shopify*.js` entrypoints stable for `server.js` and human operators.
- Files: `backend/shopify/syncConfig.js`, `backend/shopify/ordersSync.js`, `backend/shopify/customersSync.js`, `backend/scripts/fetch-shopify.js`, `backend/scripts/fetch-shopify-customers.js`, `backend/test/shopifyCustomers.test.js`, `backend/test/shopifyOrders.test.js`, `CLAUDE.md`
- Verification: `node --check backend/shopify/syncConfig.js`; `node --check backend/shopify/ordersSync.js`; `node --check backend/shopify/customersSync.js`; `node --check backend/scripts/fetch-shopify.js`; `node --check backend/scripts/fetch-shopify-customers.js`; `npm.cmd test` from `backend/`
- Commit(s): `7e3be84` `Refactor Shopify sync into backend/shopify modules`

## 2026-07-03 - Finalize frontend helper dedup
- What: Finished the remaining shared-helper/auth dedup on `work.html`, `report.html`, and `founder-dashboard.html`; removed dead `frontend/js/config.js`; and updated the safe `backend/scripts/test-work-ui.js` harness to inline shared JS so it still validates `work.html` after the helper extraction.
- Files: `frontend/js/helpers.js`, `frontend/js/premium-ux.js`, `frontend/js/config.js` (removed), `frontend/login.html`, `frontend/index.html`, `frontend/users.html`, `frontend/cod-confirmation.html`, `frontend/ops-workspace.html`, `frontend/cs-workspace.html`, `frontend/abc-workspace.html`, `frontend/work.html`, `frontend/report.html`, `frontend/founder-dashboard.html`, `backend/scripts/test-work-ui.js`
- Verification: `node --check frontend/js/helpers.js`; `node --check frontend/js/premium-ux.js`; inline-script `vm.Script` compile on all 10 `frontend/*.html` pages; `npm.cmd test` from `backend/`; `node scripts/test-work-ui.js`; local server boot + HTTP checks for `/login.html` 200, `/work.html` 302 unauthenticated, `/js/premium-ux.js` 200, `/js/helpers.js` 200, `/css/premium-ux.css` 200, `/js/config.js` 404; grep checks for stale config refs and old `202606` cache-busts.
- Commit(s): `d5cfaf1` `Frontend dedup: shared WorkspaceUtils/PremiumUX helpers, shared auth+logout bootstrap, remove dead config.js, unify cache-bust to v=20260703.`

## 2026-07-03 - Project context docs, safe cleanup, frontend helper dedup
- What: Added `CLAUDE.md`/`docs/WORKLOG.md`/`AGENTS.md` as the canonical onboarding context for any future session; removed dead/orphaned files (unused `glasafe.png`, orphaned root `node_modules`, dead `.gitignore` rule, empty stray dirs); deduplicated copy-pasted frontend helpers (`escapeHtml`, `formatMoney`, `formatDate`, `parseDbTimestamp`, `debounce`, auth-bootstrap, logout) into the existing shared `frontend/js/helpers.js` (`WorkspaceUtils`) and `frontend/js/premium-ux.js` (`PremiumUX`). No folder moves, no route changes, no server.js split - deployment layout untouched.
- Files: `CLAUDE.md`, `docs/WORKLOG.md`, `AGENTS.md`, `backend/package.json`, `.gitignore`, `frontend/js/helpers.js`, `frontend/js/premium-ux.js`, all 10 `frontend/*.html` pages, `frontend/assets/glasafe.png` (removed), `frontend/js/config.js` (removed).
- Verification: `npm test` (backend) before/after each commit; `node scripts/test-work-ui.js` before/after deleting root `node_modules` and after `work.html` edits; inline-script syntax check (`vm.Script` compile) on all 10 HTML pages; local server boot + curl checks on key routes/assets; manual browser click-through of all 10 pages.
- Commit(s): `c108966` `Add project context docs: CLAUDE.md, docs/WORKLOG.md, AGENTS.md`; `9fc55ca` `Cleanup: declare jsdom devDependency, drop orphan root node_modules, remove unused glasafe.png and dead .gitignore rule`; `d5cfaf1` `Frontend dedup: shared WorkspaceUtils/PremiumUX helpers, shared auth+logout bootstrap, remove dead config.js, unify cache-bust to v=20260703.`

## 2026-07-03 - Fix scroll anchoring on save + make Ops Mark filter multi-select (backfilled from git history)
- What: Ops workspace's Ops Mark filter became multi-select; scroll position preserved on save actions.
- Commit(s): `59f45f8` `Fix scroll anchoring on save + make Ops Mark filter multi-select`

## 2026-06-30 - Preserve workspace position + fix OFD/NDR/RTO reporting (backfilled from git history)
- What: Workspace scroll/pagination position preserved after save/action reloads; OFD/NDR/RTO reporting and historical-import handling fixed.
- Commit(s): `ccae662` `Preserve workspace position after save and action reloads`; `fce2659` `Fix OFD NDR RTO reporting and historical import handling`

## 2026-06-29 - CS workspace, founder dashboard, trend charts, customer table (backfilled from git history)
- What: Added the CS workspace page (lead replacement / debit note / store credit / refund) with its first automated test; founder dashboard filter restyle + CS nav link; daily trend charts with single-point handling; Shopify customer table.
- Commit(s): `b2ea815` `Add CS workspace page + test, founder dashboard, filter restyle, CS nav link`; `8e75966` `Add daily trend charts to Founder Dashboard with single-point handling`; `7530b4b` `customer table`

## 2026-06-24 to 2026-06-27 - Shopify customer sync (backfilled from git history)
- What: Shopify customer sync added (`fetch-shopify-customers.js`), customer tables, related patches.
- Commit(s): `12d06e0` `patch update`; `e02a89c` `Update Shopify customer sync and repo changes`; `6187712` `just check`; `5dbbf4e` `patch`

## 2026-06-23 - Team Performance admin gating + button styling unification (backfilled from git history)
- What: Restricted Team Performance report to Admin users only; unified button styling across all workspaces; general application update.
- Commit(s): `68bc5a9` `Unify button styling across all workspaces`; `10559e7` `Update application with all changes`; `1e3fbbf` `Restrict Team Performance report to Admin users only`

## 2026-06-20 - CSV import (backfilled from git history)
- What: Generic CSV import portal added and iterated on (FE work, multiple import patches).
- Commit(s): `670255e` `patch`; `fad4450` `patch 2`; `057e104` `FE`; `614f422` `csv Import`; `271b4dd` `csv import again`; `dd43a19` `csv import`

## 2026-06-18 to 2026-06-19 - Report engine + ABC/report patches, SUPER UPDATE (backfilled from git history)
- What: Reporting engine and infra added; ABC + report patches; a broad update touching multiple workspaces.
- Commit(s): `419b90f` `infra and report engine`; `2b511e3` `ABC and REPORT PATCH`; `590cdfc` `SUPER UPDATE`

## 2026-06-16 to 2026-06-17 - OPS workspace + header/ABC patches (backfilled from git history)
- What: Dedicated OPS dispatch workspace added and patched; header patches; ABC workspace patches; server patch.
- Commit(s): `5a1cb1b` `OPS WORKSPACE UPDATED`; `b9f6a11` `patch update`; `60c23eb` `patch update`; `2cc794a` `Header Patch`; `61f31a7` `Header Patch`; `de58783` `ABC Patch`; `68aa6b6` `server patch`; `d2b2ba0` `ABC PATCH`

## 2026-06-15 - COD confirmation workspace + ABC cart (backfilled from git history)
- What: COD confirmation workspace flow and filters added/fixed; master-sync behavior fixed; ABC (abandoned cart) feature added.
- Commit(s): `8c4bf7a` `Update COD confirmation workspace flow and filters`; `e9c80e4` `Fix COD confirmation and master sync behavior`; `5ea3f1e` `Update COD and OPS assignment flows`; `54954ee` `ABC CART ADDED`; `fe99255` `your message`

## 2026-06-11 to 2026-06-12 - Core NDR/OFD/RTO workspace + upload portal (backfilled from git history)
- What: Core delivery-exception workspace built (assignment flow, ordering, visibility, filters, remarks, export); portal branding; upload portal menu and sync UI fixed.
- Commit(s): `90c0b92` `Fix workspace assignment, ordering, and visibility`; `3f1c7a9` `Fix workspace ordering and assignment flow`; `8a99da8` `Update portal branding and workspace filters`; `eba458d` `Update OPS filters remarks and export`; `c0488f4` `Fix upload portal menu and sync UI`

## 2026-06-10 - Initial commit + Render deployment (backfilled from git history)
- What: Initial Express + Supabase app scaffolded (login/auth); Render deployment and login debugging fixed.
- Commit(s): `50efa75` `Initial commit`; `740d476` `Fix login debugging and Render deployment`
