# Glasafe Ops Worklog

## 2026-11-28 - Show Execution Link in AD Rights approval queue
- What: Replaced the Instagram column with an Execution link column in the Founder AD Rights queue. The API returns influencers.execution_link; the dashboard renders valid HTTP(S) URLs as safe links and shows a placeholder when missing.
- Files: backend/services/influencerCore.js, frontend/influencer-followup.html, CLAUDE.md, docs/WORKLOG.md
- Verification: Backend syntax, inline script syntax, and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Preserve AD Rights locks when enabling Payment form
- What: Fixed the permission-toggle helper that cleared disabled on every input after row rendering. It now preserves pending, approved, and saved-invoice locks while enabling editable fields elsewhere.
- Files: frontend/influencer-followup.html, docs/WORKLOG.md
- Verification: Inline script syntax and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Lock AD Rights rates while Founder review is pending
- What: Submitting an AD Rights approval request now locks rate and months while pending. The server rejects edits or removal of pending rows. Saved-invoice rows remain immutable.
- Files: frontend/influencer-followup.html, backend/services/influencerCore.js, CLAUDE.md, docs/WORKLOG.md
- Verification: Backend syntax, inline script syntax, and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Lock AD Rights rows with existing invoices
- What: The 5000 rate and 1 month row had invoice metadata but no approval record because the new column does not backfill existing rows. Saved-invoice rows now restore and lock rate/months, cannot be removed, and require Founder approval for replacement uploads; the backend enforces the same values.
- Files: frontend/influencer-followup.html, backend/services/influencerCore.js, CLAUDE.md, docs/WORKLOG.md
- Verification: Backend syntax, inline script syntax, and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Diagnose Founder AD Rights queue failure
- What: A read-only Supabase check confirmed the queue error was caused by the missing influencers.payment_ad_rights_approval column (42703). The additive migration was prepared locally; it was later applied manually by the user.
- Files: docs/WORKLOG.md
- Verification: Read-only Supabase REST schema query; no database writes.
- Commit(s): pending in working tree

## 2026-11-28 - Restore local portal login connectivity
- What: The local Node server lacked outbound network access, causing Supabase login fetches to fail with EACCES. Restarted the app with network access on port 5001; an invalid-account diagnostic reached Supabase and returned 401.
- Files: docs/WORKLOG.md
- Verification: GET /health and read-only diagnostic POST /api/login.
- Commit(s): pending in working tree

## 2026-11-28 - Match approvals to legacy AD Rights rows
- What: Founder approvals now associate with a saved AD Rights row by its unique rate/month pair if a legacy row ID differs from the approval ID. Server validation covers the same association.
- Files: frontend/influencer-followup.html, backend/services/influencerCore.js, docs/WORKLOG.md
- Verification: Backend syntax, inline script syntax, and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Refine AD Rights approval row layout
- What: Separated amount, approval, invoice, and removal areas so approval controls do not crowd the total. Added creator ID guidance and clarified retained invoice status.
- Files: frontend/influencer-followup.html, docs/WORKLOG.md
- Verification: Inline script syntax and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Add per-row Founder approval for AD Rights invoices
- What: Added per-row approval requests, a Founder review queue, invoice gating, server validation of approved values, and an additive manual Supabase migration.
- Files: backend/services/influencerCore.js, backend/server.js, backend/sql/creator_ad_rights_approval.sql, frontend/influencer-followup.html, CLAUDE.md, docs/WORKLOG.md
- Verification: Backend syntax, inline script syntax, and diff checks passed. SQL was not applied by the agent.
- Commit(s): pending in working tree

## 2026-11-28 - Sort Creator List alphabetically
- What: Creator profiles are sorted by displayed name ascending after filtering and before pagination, with a stable ID tie-break.
- Files: frontend/influencer-followup.html, docs/WORKLOG.md
- Verification: Not run.
- Commit(s): pending in working tree

## 2026-11-28 - Fix Creator List pagination and name search
- What: Creator list pagination uses deterministic ordering, and search waits for all profile pages before filtering. Added regression coverage for a name beyond the first page.
- Files: backend/services/influencerCore.js, frontend/influencer-followup.html, backend/test/influencerFrontend.test.js, docs/WORKLOG.md
- Verification: Earlier focused tests passed: 63 passed, 6 skipped; syntax and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-28 - Diagnose intermittent Creator List visibility
- What: Traced visibility to partial/background pagination or stale page data, with non-deterministic ordering as a secondary risk.
- Files: frontend/influencer-followup.html, backend/services/influencerCore.js, backend/sql/creator_profiles_and_works.sql, docs/WORKLOG.md
- Verification: Read-only source inspection; no live database query or deployment.
- Commit(s): pending in working tree

## 2026-11-28 - Make Approach concept fields optional
- What: Made Concept of Idea, Concept Link, and Script Link optional while retaining validation for supplied values.
- Files: frontend/influencer-followup.html, backend/services/influencerCore.js, backend/test/influencerCore.test.js, docs/WORKLOG.md
- Verification: Earlier focused tests passed: 28 core tests and 62 frontend tests; syntax checks passed.
- Commit(s): pending in working tree

# Glasafe Ops Worklog

## 2026-11-26 - Normalize Shadowfax delivery, NDR, and return statuses
- What: Shadowfax resolution now prioritizes return states, emits numbered `NDR n` for delivery exceptions with positive attempt counts, resolves the observed raw statuses, and marks a combination mapped when its outcome is known. Added and ran a dry-run-first backfill to remap stored Shadowfax rows and refresh their master-order workflows.
- Files: `backend/services/courierStatus.js`, `backend/services/shadowfaxImport.js`, `backend/scripts/remap-shadowfax-statuses.js`, `backend/test/courierStatus.test.js`, `backend/test/shadowfaxImport.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Shadowfax/courier tests passed (9 tests); `node --check`, `--help`, and the dry-run preview passed. Applied 124 source-row remaps; 73 master rows changed, journey logs completed, and report facts refreshed for 124 order IDs without errors. Read-only post-check found 1,545 mapped Shadowfax rows and zero rows with `status_is_mapped = false`: 22 NDR 1, 10 NDR 2, 27 RTO In Transit, and 12 RTO. A latest-row join found 17 Shadowfax order IDs without a matching `master_orders` row. App code is not deployed yet.
- Commit(s): pending

## 2026-11-17 - Add React Founder Dashboard migration and protected rollout
- What: Added the TypeScript/Vite React Founder Dashboard under `backend/founder-ui/` with TanStack Query, shared dashboard controls/charts/tables, all seven sections, controlled Monthly Inputs, Incentive Engine assignments/settings, hash navigation, explicit refresh behavior, and server-derived reporting values. The generated build is served from `/founder-ui/assets/` while the entry remains behind founder authentication.
- Rollout: `FOUNDER_DASHBOARD_UI=legacy` keeps the current HTML page, `preview` enables React with `?ui=react`, and `react` makes React the default; `?ui=legacy` is always the rollback path. The legacy `frontend/founder-dashboard.html` remains intact.
- Incentive fix: Removed unrelated order-log variables from the settings-save handler so a successful upsert returns success; React actions use one mutation handler each and invalidate dashboard queries after successful writes.
- Files: `backend/founder-ui/`, `backend/package.json`, `backend/package-lock.json`, `backend/server.js`, `backend/test/founderReact.test.js`, `docs/WORKLOG.md`
- Verification: `npm run founder:typecheck`, `npm run founder:build`, `npm run founder:test`, `node --test test/founderReact.test.js`, full `npm test` (202 pass, 7 optional skips), and `npm run test:browser -- --workers=1` (3 pass). No database changes, deployment, or push.
- Commit(s): pending

## 2026-11-13 - Restore Users table horizontal scrolling
- What: Restored `#usersPanel` as the actual horizontally scrollable table container after the Users-page visual redesign introduced an inner wrapper. The existing scrollbar, left/right controls, scroll position preservation, and loading behavior now target the same element again.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Users-page contract test passed; backend syntax check and `git diff --check` passed.
- Commit(s): pending

## 2026-11-13 - Modernize Users administration page
- What: Redesigned `users.html` as a modern administration screen with a dashboard hero, employee summary cards, grouped permission sections, responsive table presentation, and improved dialogs. Preserved the existing employee CRUD, password reset, activation, pagination, horizontal scrolling, permission dependencies, IDs, API routes, and payload behavior.
- Files: `frontend/users.html`, `backend/test/usersFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Users-page contract test passed; inline Users script parsed; backend syntax checks and `git diff --check` passed. No API, database, or shared-page changes.
- Commit(s): pending

## 2026-11-13 - Unify Instagram creator follow-up history
- What: Updated the Instagram creator profile history API to merge profile-level follow-ups with follow-ups attached to linked legacy campaign records, deduplicating migrated rows before pagination. Hardened Creator List pagination against concurrent partial/full loads and exposed a visible error state when background profile loading fails.
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Profile follow-up merge regression passed; focused follow-up frontend tests passed; inline portal script parsed with `vm.Script`; backend syntax checks and `git diff --check` passed. No live database changes, server start, deployment, or push.
- Commit(s): pending

## 2026-11-11 - Document every current page and application architecture
- What: Replaced the creator-focused README with a source-reviewed guide to all 11 pages, frontend/backend workflows, permissions, claims, report and incentive formulas, creator stages/concurrency, chat/tasks, ingestion, database contracts, configuration and deployment. Added a complete 164-declaration HTTP route inventory, editable architecture SVG, rendered PNG and local Windows renderer. Recorded current metric-label semantics and existing Incentive Engine issues without changing application behavior.
- Files: `README.md`, `docs/API_ROUTES.md`, `docs/architecture.svg`, `docs/architecture.png`, `docs/render-architecture.ps1`, `docs/WORKLOG.md`
- Verification: Local page/route inventory and documentation-link checks, SVG/XML/image rendering and visual inspection, renderer syntax check, and `git diff --check`. No app server, full suite, live integration or database changes. Reviewed project-brain maintenance needs; this task's current app-wide reference is the README, while historical notes remain dated context.

## 2026-11-06 - Keep Creator workspace saves visible without reload
- What: Creator profile saves now update the in-memory Creator List and Dashboard immediately from the saved response. Work creation inserts the returned work into the Work List and updates the cached creator work summary before scheduling background refreshes. Approach, Negotiation, Execution, and Payment saves patch the linked work stage and refresh the Work List without clearing its current rows.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed. No tests, server, database, or external services were run.
- Commit(s): pending

## 2026-11-06 - Use the displayed Creator Quotation limit for quotation rounds
- What: Quotation-round button enablement and acceptance now use the same limit shown in the main Negotiation form, with the Creator Quotation as fallback. The disabled Accept tooltip includes the actual limit, avoiding a stale or mismatched hidden round limit.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Frontend inline JavaScript syntax and `git diff --check` passed. No server or database changes were made.
- Commit(s): pending

## 2026-11-06 - Allow Instagram as an Approach contact channel
- What: Production logs showed Approach saves for the dummy creator were rejected by the `influencers_approached_via_check` constraint because it allowed Whatsapp, Call, and Email but not Instagram. Added a repeatable schema update and applied it to GLASAFE Supabase to align the constraint with the existing form and API.
- Files: `backend/sql/creator_approach_instagram_channel.sql`, `docs/WORKLOG.md`
- Verification: Confirmed the live constraint includes Instagram and a read-only SQL predicate returns true. The failed update left the row unchanged; no app server was run.

- Commit(s): pending

## 2026-11-06 - Attribute below-limit Negotiation acceptance to the team member
- What: Work List substatus now identifies the employee who accepted a deal within the team limit instead of displaying the shared database `approved` flag as Founder approval. The negotiation API saves the accepting employee and timestamp to the existing work response attribution fields, with the assigned employee name as a fallback for older team-accepted records.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `node --check` passed for `backend/server.js` and `backend/services/influencerCore.js`; the inline page script passed `node --check`; `git diff --check` passed. No live database changes or server were run.
- Commit(s): pending

## 2026-11-06 - Prevent Founder requests from rejected work
- What: Traced the latest live approval attempt to a work already rejected earlier. Its legacy `quotation_status` remained `declined`, so the database trigger correctly kept the linked work rejected even though the negotiation API had accepted another request. Negotiation now opens read-only for rejected work, and the API returns a conflict instead of reporting a misleading save.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Live read-only Supabase inspection confirmed the rejected state and enabled trigger. Targeted checks passed for a ₹2,000 acceptance under a ₹2,700 limit, an above-limit Founder request, and the rejected-work 409 guard; backend and inline page-script syntax checks plus `git diff --check` passed. No database changes or server were run.
- Commit(s): pending

## 2026-11-06 - Restore Negotiation decision actions
- What: Negotiation actions now validate only the active Our Quotation / Final Deal field instead of the entire form. Unused or hidden rejection and quotation-round fields can no longer prevent Accept, Renegotiate, or Founder approval actions from running; the rejection reason remains enforced by its own submit handler.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend and inline page-script syntax checks plus `git diff --check` passed; no server or workflow tests were run.
- Commit(s): pending

## 2026-11-06 - Add reasoned rejection to Negotiation and restrict work assignees
- What: Replaced the duplicate Cancel action with a Negotiation Reject flow that requires a reason, records the rejection through the existing legacy-to-work status trigger, and shows the reason in work details. Work List assignee choices now match the active Social/Performance filter, with backend enforcement on reassignment.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/services/influencerCore.js` and `git diff --check` passed; no app server, database, or workflow tests were run.
- Commit(s): pending

## 2026-11-06 - Limit Work List assignee filter to Social and Performance
- What: The Work List assignee filter now offers only active employees whose User Management designation is Social or Performance. It no longer adds assignees inferred from work rows; the All assignees option continues to include every work.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed; no application tests or server were run.
- Commit(s): pending

## 2026-11-06 - Show original and negotiated rates together in work details
- What: Creator List and Work List detail cards now show Original Quote and Negotiated Rate side by side with the same value size and aligned labels. The original amount is read from the work summary or linked legacy creator record, while quotation rounds remain in the expandable negotiation history.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page-script syntax check and `git diff --check` passed. No server or workflow tests were run.
- Commit(s): pending

## 2026-11-06 - Align creator work history details
- What: Work List details now show the selected creator's full work history and consistent work/active/payment totals, while retaining the selected work's richer details. Added Instagram as an Approach contact channel in the form and server validation.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `docs/WORKLOG.md`
- Verification: Not run (not requested).
- Commit(s): pending

## 2026-11-06 - Improve creator quotation and negotiation layouts
- What: Replaced the dense Creator Quotation table with labeled video and AD Rights line cards, add-item controls, and aligned total cards. Negotiation now presents the creator quote and 30% limit in equal summary cards, with the offered/final amount below; quotation history uses a wider, aligned action area and responsive sizing.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page-script syntax check and `git diff --check` passed. Portal screenshot inspection was unavailable because the computer-use browser host was unavailable; no server was started.
- Commit(s): pending

## 2026-11-06 - Fix creator work assignees and quotation-round acceptance
- What: Founder Approval now displays the assignee saved on that work, independent of the creator profile handler. Quotation-round acceptance now derives the 30% limit from the Creator Quotation and synchronizes the live price input before enabling or processing Accept, so subsequent rounds follow the same threshold as the first.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/services/influencerCore.js`, inline page-script syntax check, and `git diff --check` passed. No server or workflow tests were run.
- Commit(s): pending

## 2026-11-05 - Correct creator quotation approval flow
- What: Approach now records the Creator Quotation without queuing Founder review. Negotiation labels identify the Creator Quotation, 30% Our Quotation Limit, and Our Quotation / Final Deal; the team may accept at or below the limit only below ₹15,000, while prices at/above ₹15,000 or above the limit require explicit Founder approval. Updated the compatibility trigger so only explicit negotiation requests enter Founder review and cleared stale initial-quote requests.
- Schema: Applied `creator_negotiation_founder_request_only.sql` to the configured GLASAFE Supabase project; pre-apply inspection found two stale pending initial quotes. Post-apply verification confirmed zero pending initial quotes and zero pending Founder requests.
- Files: `backend/services/influencerCore.js`, `backend/sql/creator_founder_decision_workflow.sql`, `backend/sql/creator_negotiation_founder_request_only.sql`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/services/influencerCore.js`, `git diff --check`, Supabase schema inspection, and post-apply read-only verification passed. No workflow tests were run.
- Commit(s): pending in working tree


## 2026-11-05 - Make creator work assignments independent and auditable
- What: New works copy the Creator Handled By value into a work-level assignee. Work List now supports changing that assignee without changing the creator profile, and work details plus CSV exports show assignment periods and who made each change.
- Schema: Applied `creator_work_assignment_history` and `creator_work_assignment_indexes` to GLASAFE Supabase. Backfilled 170 current works with their creator handler and an initial assignment history row; verified all 170 works have one active history period, the two RPCs exist, and history is RLS-enabled with no authenticated read grant.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/creator_work_assignment_history.sql`, `backend/sql/creator_work_assignment_indexes.sql`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Commit(s): 79b47d5 Track creator work ownership independently
- Verification: Supabase read-only verification confirmed 170 works, 170 history rows, 170 active periods, no work missing a current period, expected indexes, and correct history-table access. Backend and frontend inline script syntax parsed; `git diff --check` passed. No app server or workflow test was run.
## 2026-11-05 - Restore work visibility and stage actions
- What: The Work List now falls back to the existing profile/work APIs when the running backend has not yet registered the global work-directory route; newly saved works are inserted immediately if a refresh cannot return them. Work details now show explicit Open form/Review/Locked actions for Approach, Negotiation, Execution, and Payment, and refresh after decision or stage saves so the next eligible form unlocks without reopening the deal.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page script parsed successfully; `git diff --check` passed. No server or tests were run.
- Commit(s): pending in working tree

## 2026-11-05 - Rename creator tabs and simplify current status dashboard
- What: Renamed Create Work to Work List and Creator Dashboard to Dashboard. Dashboard now shows Creator, Team, and Current Status; active works show the latest active stage underneath, while creators with no active work show Previously worked and their latest work status (including Payment complete). Status filters follow the displayed main/substatus values.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check services/influencerCore.js`; inline page script parsed successfully; `git diff --check` passed. No server was started.
- Commit(s): pending in working tree

## 2026-11-05 - Remove duplicate preview from creator profile editing
- What: Editing a saved creator now hides the preview card because the same profile values are already in the editable form. Updated the dialog description and kept the draft preview behavior for Add Creator.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page script parsed successfully; `git diff --check` passed. No server was started.
- Commit(s): pending in working tree

## 2026-11-05 - Collapse Add Work form by default
- What: The Create Work destination now opens on the Work List; the form appears only after clicking Add Work. Added Save Work and Cancel controls, and close the form after saving or switching away.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page script parsed successfully; `git diff --check` passed. No server was started.
- Commit(s): pending in working tree

## 2026-11-05 - Add a date-sorted work directory to Create Work
- What: Added an Add Work action followed by a newest-first paginated work list. Opening a work loads its linked campaign record in the existing deal-history dialog, including negotiation rounds, rate, founder decision, and workflow stages. Added lightweight list and individual detail APIs; legacy campaign details are fetched only when a work is opened. Follow-up screenshot review also set explicit work-table column widths and replaced raw HTML from an outdated running API with a clear restart/deploy message.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`; `node --check services/influencerCore.js`; inline page script parsed successfully; `git diff --check` passed. No server or tests were run.
- Commit(s): pending in working tree

## 2026-11-05 - Speed up Creator Dashboard loading
- What: Added a lightweight creator-profile summary response that avoids loading full legacy campaign rows for every dashboard record. Creator profile pages now load concurrently after the first page, work history loads only when opened, and the dashboard renders 50 rows at a time with Load more and filter-reset pagination.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `node --check services/influencerCore.js`; inline page script parsed successfully; `git diff --check` passed. No server was started.
- Commit(s): pending in working tree

## 2026-11-05 - Show founder approvals on Creator Dashboard
- What: Added an Admin-only pending price-approval alert to Creator Dashboard with a direct action that opens the Founder Approval queue. The existing Create Work badge remains the persistent count indicator; non-Admin users do not see the dashboard alert, and the server-side Admin check remains authoritative for access.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline page script syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-05 - Add creator profile and work workspace
- What: Added the three primary creator destinations: profile-only Add Creator, Create Work with a creator, work name, and optional brief, and a one-row-per-profile Creator Dashboard with search/team/relationship/latest-status filters, profile details, follow-up history, work history, and active-work counts. Added profile/work APIs, an additive migration that maps every existing influencer row to a work and follow-up to a profile, a transactional work-creation RPC, founder decision audit fields, and a trigger to mirror compatibility workflow writes into the linked work record.
- Files: `backend/sql/creator_profiles_and_works.sql`, `backend/services/influencerCore.js`, `backend/server.js`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`; `node --check services/influencerCore.js`; inline page script parsed successfully; `git diff --check`. No tests or live database operations were run. The manual Supabase migration is required before deploying/using the new creator workspace.
- Commit(s): pending in working tree

## 2026-11-05 - Separate creator relationship from latest campaign status
- What: Replaced per-stage Creator List columns with Relationship and Latest work status. Relationship is stored independently from the intake question about whether the creator previously worked with us; existing campaign rows are backfilled to Previously worked, and new profiles default to that value. Applied the additive migration to GLASAFE Supabase after user approval; a read-only query verified all 167 rows are `previously_worked`.
- Files: `backend/services/influencerCore.js`, `backend/sql/add_creator_relationship_status.sql`, `frontend/influencer-followup.html`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --test test/influencerCore.test.js test/influencerFrontend.test.js` (82 passed, 0 failed, 5 skipped); `node --check services/influencerCore.js`; `git diff --check`. Live schema verified with `relationship_status` counts (167 previously_worked, 0 currently_working).
- Commit(s): pending in working tree

## 2026-11-05 - Align creator workflow columns and smooth creator search
- What: Centered the Approach, Negotiation, Execution, Payment, and Actions columns within the creator list table while keeping creator names left-aligned for readable identity scanning. Search keeps the current table visible during a fresh result load, and dropdown filters now apply immediately to the already-loaded rows without triggering a network reload.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `node --test test/influencerFrontend.test.js` (59 passed, 5 skipped); `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-05 - Include negotiated rates in creator history totals
- What: Creator history Total paid now includes each campaign's accepted/negotiated rate even when no payment invoice has been uploaded, with recorded payment AD Rights added when applicable. Updated the history explanation and added regression coverage for Krishna's eight campaigns (₹64,000 total).
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `node --test test/influencerCore.test.js` (22 passed); `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-04 - Deduplicate Creator List and refine workflow indicators
- What: The Creator List now loads all creator profile pages, groups case-insensitive Instagram usernames into one row using the newest matching profile, and paginates/counts/exports unique creators. Replaced oversized CSS check/cross marks with compact accessible SVG status icons while preserving stage permissions and history actions.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --test test/influencerFrontend.test.js` (59 passed, 0 failed, 5 skipped); `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-04 - Add NDR/OFD/RTO courier filter
- What: Added an All Couriers / Delhivery / Shadowfax / Shiprocket selector to the NDR/OFD/RTO workspace. The selection filters paginated results and CSV exports, works through the fallback query path, and clears with Reset. Updated the live Supabase RPC.
- Files: `frontend/work.html`, `backend/server.js`, `backend/services/workspaceOrderFilters.js`, `backend/sql/get_workspace_orders_paginated.sql`, `backend/test/workspaceOrderFilters.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: 7 focused workspace filter tests passed; backend syntax and `git diff --check` passed. Live RPC returned only the selected courier in each filtered page (54,093 Delhivery, 153 Shadowfax, 34,087 Shiprocket; 95,407 for All Couriers). The authenticated Render workspace showed the new selector; selecting Delhivery showed Delhivery-only cards, and restoring All Couriers showed mixed courier rows.
- Commit(s): b419922 Add courier filter to NDR workspace

## 2026-11-04 - Add Shadowfax daily shipment import
- What: Added the Shadowfax daily CSV upload and AWB-keyed delta upsert, initial status mapping with unmapped-status review, Delhivery > Shadowfax > Shiprocket precedence, journey attempts, RTO courier choice, and Shadowfax shipping charges in Founder P&L. Applied the Shadowfax schema, founder cost column, courier RPC updates, and service-role-only courier RPC grants to the GLASAFE Supabase project.
- Files: `frontend/index.html`, `frontend/work.html`, `frontend/founder-dashboard.html`, `backend/server.js`, `backend/scripts/sync.js`, `backend/services/shadowfaxImport.js`, `backend/services/courierStatus.js`, `backend/services/founderMetrics.js`, `backend/services/syncService.js`, `backend/sql/`, `backend/test/`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: 22 focused tests passed before the Founder P&L addition. After that addition, JavaScript syntax checks and `git diff --check` passed. Supabase checks confirmed the new tables/column and service-role-only function grants.
- Commit(s): f0e3dd4 Add Shadowfax courier support

## 2026-11-04 - Search the visible Creator List
- What: Added a search box and magnifying-glass submit button to the main Creator List, supporting Enter, partial names/usernames, and Instagram profile URLs. Search loads all pages, respects filters/export, distinguishes unique creators from campaign records, and restores pagination when cleared.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused jsdom checks cover partial/case-insensitive search, handles, shared profile URLs, matches beyond page one, repeated campaigns, no matches, clearing, filters, CSV export, and pagination. No live database writes or backend changes.
- Commit(s): pending in working tree

## 2026-11-04 - Show imported campaign rates and execution dates in history
- What: Extended creator history responses with negotiated rates and execution dates, and added original quotation, video rate, negotiated rate, and execution-date columns to the repeat-campaign popup. No Supabase schema or data changes were needed.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Read-only Supabase audit confirmed Krishna has 8 records with saved quotation, video rate, negotiated rate, and execution dates. Focused creator tests passed: 79 passed, 0 failed, 5 skipped. Live service check returned all 8 execution dates.
- Commit(s): pending in working tree

## 2026-11-04 - Import legacy creator campaigns
- What: Added a guarded one-time CSV importer and loaded the approved legacy creator CSV into the existing Supabase `influencers` table. The importer preserves repeated Instagram usernames as separate campaign rows, converts product text when unambiguous, leaves confirmed missing workflow/payment fields blank, and refuses to run against a non-empty creator table.
- Files: `backend/scripts/import-influencer-csv.js`, `docs/WORKLOG.md`
- Verification: Dry-run validated 165 rows, 123 unique usernames, and 42 repeat rows. Live import inserted and verified 165 rows; final Supabase check confirmed 123 unique usernames, 27 repeat groups, 0 assignment mismatches, 36 blank execution-product arrays, 25 blank execution dates, and 0 payment invoice rows. No tables or SQL schema were changed; 2 ambiguous product lines were left blank for review and `active_domain` was skipped because the live table does not expose that column.
- Commit(s): pending in working tree

## 2026-11-03 - Split Instagram Creator view and edit permissions
- What: Added separate Creator View Access and Creator Edit Access handling across employee auth, User Management, Creator page controls, and creator API routes. Existing `instagram_creator_access` remains a compatibility fallback; SQL is being applied manually by the user and was not executed by the agent.
- Files: `backend/services/authCore.js`, `backend/server.js`, `frontend/influencer-followup.html`, `frontend/users.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused API/frontend/navigation tests passed (69 passed, 5 skipped); syntax checks and `git diff --check` passed. SQL was not executed by the agent.
## 2026-11-03 - Map engineering improvement plan
- What: Added a codebase system map and phased improvement plan for Supabase Postgres, backend engineering, API contract testing, and 100–200-user k6 testing. Added paired reusable backend, Schemathesis, and k6 specialist roles and expanded the Postgres role.
- Files: `docs/ENGINEERING_REVIEW.md`, `AGENTS.md`, `PROJECT_BRAIN.md`, `.agents/agents/`, `.claude/agents/`, `docs/WORKLOG.md`
- Verification: Source inventory found 11 HTML pages, 16 backend services, 68 `.sql` files, 23 test files, and 146 Express route registrations in a 7,579-line `backend/server.js`; no tracked OpenAPI, Schemathesis, k6, or CI workflow files were found. Read-only GLASAFE advisor and metadata checks found `public.chat_messages` RLS disabled with anon/authenticated SELECT/INSERT/UPDATE/DELETE grants. `refresh_report_order_facts` is SECURITY DEFINER, has default-NULL arguments and no fixed search_path, and is executable by anon/authenticated; its checked-in function body truncates/rebuilds the full facts table when all args are NULL. Static review also confirmed no accepted-status guard in the Approach update and found up to 50/51 memory-buffered uploads capped at 20 MB each. Other advisor items: 21 mutable-search-path function warnings; 7 unindexed foreign keys; 1 duplicate-index warning; 92 unused-index notices. No live changes, API fuzzing, load test, or application tests run.
- Commit(s): pending in working tree

## 2026-11-03 - Move creator history to Name popup control
- What: Replaced the inline History pill with a small downward-triangle button beside the creator name. Clicking it opens the existing history popup with the same summary cards and full campaign table; the Instagram username remains a plain identifier.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Creator frontend tests passed (57 passed, 5 skipped); `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-11-03 - Make explicit Creator Edit=false authoritative
- What: Fixed the rollout compatibility fallback so an explicit new Edit Access value of false is not overridden by the legacy `instagram_creator_access` flag. View-only users now remain read-only after the new SQL columns are present.
- Files: `backend/services/authCore.js`, `backend/server.js`, `frontend/influencer-followup.html`, `frontend/users.html`, `frontend/js/premium-ux.js`, `backend/test/influencerApi.test.js`, `docs/WORKLOG.md`
- Verification: focused API/frontend/navigation tests passed (69 passed, 5 skipped); syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-02 - Hide Instagram navigation from unauthorized users
- What: Instagram navigation and page access now use the same rule: ADMIN users or employees with Instagram Creator Access can see and open the Instagram workspace; other users do not see the icon and are redirected if they request the page directly.
- Files: `backend/server.js`, `frontend/js/premium-ux.js`, `backend/test/influencerFrontend.test.js`, `backend/test/premiumUxNavigation.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused navigation/auth tests passed (56 passed, 0 failed, 5 skipped); full `npm test` passed with 172 tests passing, 0 failing, and 7 skipped; syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-02 - Keep the shared Glasafe logo visible
- What: Scoped the Upload navigation permission selector to `.app-nav__links`, preventing it from hiding the shared Glasafe logo link, which intentionally also points to `/index.html`.
- Files: `frontend/js/premium-ux.js`, `backend/test/premiumUxNavigation.test.js`, `docs/WORKLOG.md`
- Verification: logo/navigation regression test passed; full `npm test` passed with 173 tests passing, 0 failing, and 7 skipped; syntax and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-02 - Make Instagram Creator Access exclusive for non-admins
- What: Non-admin users with Instagram Creator Access now see only the Instagram Creator tab and are server-redirected away from all other protected pages, while ADMIN users retain all pages and existing permissions.
- Files: `backend/server.js`, `frontend/js/premium-ux.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check` passed for server and shared UX code; `npm test` passed with 168 tests passing, 0 failing, and 7 skipped.
- Commit(s): pending in working tree

## 2026-11-02 - Restore Users table horizontal scrolling
- What: Removed the narrow-screen card transformation from the Users page so its wide permissions table remains inside the horizontal scroll container at every viewport width.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Served `/users.html` returned HTTP 200, scroll CSS was present, and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-02 - Configure Lefthook security checks
- What: Added Lefthook as a backend development dependency, configured repository-root pre-commit checks for Gitleaks, Knip, jscpd, and OSV-Scanner, and installed the Git pre-commit hook.
- Files: `lefthook.yml`, `backend/package.json`, `backend/package-lock.json`, `.git/hooks/pre-commit`, `docs/WORKLOG.md`
- Verification: `npm test` passed with 168 tests passing, 0 failing, and 7 skipped; Lefthook 2.2.2 config dump verified.
- Commit(s): pending in working tree

## 2026-10-31 - Calculate Execution Product Cost from product map prices
- What: Product options now return `db_price`; the Execution product picker calculates Product Cost as the sum of price × quantity and feeds the existing Total Cost to Company calculation. Product Cost is read-only in the form.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerCore.test.js`, `README.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused product/core and creator frontend tests pending final run; no live SQL or database writes performed.
- Commit(s): pending in working tree

## 2026-10-31 - Refine Payment AD Rights layout
- What: Reworked Payment AD Rights rows into balanced cards with aligned Rate, Months, Total, Invoice, and Remove controls, clearer total emphasis, improved file-name spacing, and a two-column mobile layout.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Creator frontend suite: 52 passed, 0 failed, 5 skipped; Node syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Show Accept for eligible Negotiated Rates
- What: The primary Negotiation action now displays `Accept` when the rate is below both the Highest Closing Rate and ₹15,000. Rates at or below the closing rate but meeting the amount threshold display `Send to Founder`; exact closing-rate and founder-required paths remain available.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Creator frontend/core/workflow suite: 72 passed, 0 failed, 6 skipped; Node syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Allow direct team acceptance below both negotiation thresholds
- What: Negotiated rates below both the 30% Highest Closing Rate and ₹15,000 now persist as `team_accepted`, complete Negotiation, and unlock Execution without Founder Approval. Founder review remains required when either threshold is met or exceeded.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `README.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Creator frontend/core/workflow suite: 72 passed, 0 failed, 6 skipped; Node syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Show pending quotation actions as Accept
- What: Changed pending Negotiation quotation-round buttons to display `Accept`; they display `Accepted` only for rounds already persisted with accepted status. Existing persistence and Founder Approval gating remain unchanged.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused creator frontend/core/workflow suite: 72 passed, 0 failed, 6 skipped; Node syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Make Founder Approval regression tests order-independent
- What: Updated the two Founder Approval AD Rights/First Quote tests to locate rendered rows by creator name instead of assuming fixture insertion order. Production Founder Approval code was unchanged.
- Files: `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Influencer frontend suite: 52 passed, 0 failed, 5 skipped; `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Enforce optional Execution Tracking Link at runtime
- What: Added an explicit frontend runtime guard for Tracking Link and regression coverage confirming blank Tracking Link normalizes to `NULL` in Execution saves.
- Verification: Focused execution core/frontend tests passed (2/2); server syntax and `git diff --check` passed.
- Note: The repository and backend already had the optional rule; an existing browser/server process may need a hard refresh or restart to load it.

## 2026-10-31 - Compact Founder Approval action columns
- What: Reduced Founder Approval table spacing and column widths, tightened action buttons, and made the Founder Action column sticky so Accept/Reject stays visible instead of leaving the panel when Creator/Instagram content is long.
- Verification: Focused Founder Approval tests passed (3/3); syntax and `git diff --check` passed.

## 2026-10-31 - Keep Founder Approval info tooltips in the viewport
- What: Added viewport-aware fixed positioning for Founder Approval `i` tooltips. They now choose above/below placement, stay within horizontal and vertical viewport bounds, scroll internally when needed, and work for hover and keyboard focus without table overflow clipping.
- Verification: Focused Founder Approval tooltip/hydration tests passed (2/2); syntax and `git diff --check` passed.

## 2026-10-31 - Fix Founder Approval quote values and tooltip clipping
- What: Founder Approval now derives First Quote, Video cost, AD Rights cost, and 30% Limit from saved Approach totals/rows, hydrates the full creator record when the list row is incomplete, and allows the information tooltip to render outside the panel without clipping.
- Verification: Focused Founder Approval tests passed (3/3), including incomplete-list hydration and original quote fallback values; syntax/diff checks passed.

## 2026-10-31 - Move creator preview above profile form
- What: Renamed Creator List/card Edit actions to View, changed the dialog title to View Creator, moved the creator preview above the profile form, populated it automatically for saved creators, and kept the editable profile section below with live unsaved-change preview updates.
- Verification: Focused creator frontend tests passed (2/2); server syntax and `git diff --check` passed.

## 2026-10-31 - Add custom creator category and rename metrics heading
- What: Added a Custom Content Categories option with the same conditional text input and edit/reload behavior as Content Language. Renamed the Add Creator section heading from Instagram performance to Instagram Metrics.
- Verification: Focused creator-form frontend tests passed (2/2); server syntax and `git diff --check` passed.

## 2026-10-31 - Make Execution and Payment dates optional
- What: Made Execution Tracking Link and Execution Date optional, and allowed Payment Date of Contract and Date of Payment (Unpaid) to save as null for later editing. Updated frontend required flags, backend normalization, Payment completion logic, tests, and workflow documentation.
- Verification: Focused execution/payment core and frontend tests passed (5/5); server syntax and `git diff --check` passed.
- Rollout: No SQL or live database change was required.

## 2026-10-31 - Fix creator forms PDF page clipping
- What: Updated the generated print preview to use the full A4 width, allow workflow sections to split across pages, wrap long field/table content, and delay printing until layout has settled. This prevents only part of the report from appearing in the PDF.
- Verification: Focused Creator Forms preview tests passed (2/2); `git diff --check` passed.

## 2026-10-31 - Use supported follow-up preview page size
- What: Changed Creator Forms preview follow-up pagination from `limit=100` to the API-supported `limit=50`, resolving the `Invalid page size or offset` error.
- Verification: Focused Creator Forms preview tests passed (2/2); `git diff --check` passed.

## 2026-10-31 - Fix blank creator forms preview window
- What: Removed detached popup features from the Creator Forms preview and added explicit same-origin document replacement for loading, report, and error states. This ensures async report content is written into the opened window instead of leaving it blank.
- Verification: Focused Creator Forms preview tests passed (2/2); `git diff --check` passed.
- Rollout: No backend, SQL, live database, deployment, or push was performed.

## 2026-10-31 - Add creator forms print preview
- What: Added Download Forms beside Edit in Creator List Actions. The selected creator opens a browser print preview containing profile information, Approach quote rows/totals and communication files, Negotiation rounds, Execution, Payment including separate Payment AD Rights, and all paginated follow-up history. Incomplete workflow stages remain visible as Not completed, values are escaped, and print controls are hidden in print output.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `README.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Creator List/Forms tests passed (4/4), including selected-creator isolation, report ordering, XSS-safe rendering, workflow values, incomplete stages, follow-up pagination, and print controls.
- Rollout: No backend route, SQL, live database, deployment, or push was performed.
- Commit(s): pending in working tree
## 2026-10-31 - Add focused AD Rights and First Quote regression checks
- What: Added focused checks for live calculation, save/reopen, editing, clearing, repeated saves, invalid/incomplete and overflow values, existing blank records, concurrent complete writes, and multi-row First Quote tooltip totals with keyboard focus.
- Files: `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused core AD Rights checks: 2 passed. Focused frontend AD Rights/Founder Approval checks: 4 passed; legacy tests for the removed multi-column schema remain skipped.
- Commit(s): pending in working tree

## 2026-10-31 - Add Founder Approval First Quote breakdown
- What: Added an accessible `i` tooltip beside First Quote in Founder Approval showing original Approach Video and AD Rights costs, with saved-total precedence, quote-row fallback, zero preservation, and `Not recorded` handling. Payment AD Rights remains separate.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Four focused Founder Approval frontend tests pass, including hover/focus structure and fallback behavior.
- Rollout: No SQL or backend change required.

## 2026-10-31 - Fix local Payment AD Rights persistence runtime
- What: Added server/frontend persistence confirmation so the Payment dialog cannot silently close when AD Rights was omitted, and restarted the stale local Node process that had been running pre-change code since 2026-10-30.
- Verification: Supabase aggregate showed no prior non-null AD Rights saves; core and focused Payment tests pass; localhost port 5000 now runs the latest server as PID 20616 and serves the login page successfully.
- Rollout: Local runtime updated only; no live creator row, SQL object, deployment, or push was changed.

## 2026-10-31 - Restore Payment AD Rights on dialog reopen
- What: Fixed Payment reopening to refresh the creator row from the authenticated creator endpoint before restoring the saved AD Rights string, while retaining the cached form for immediate display.
- Verification: Confirmed the live creator-list RPC exposes `payment_ad_rights`; focused Payment frontend tests pass after the read-back fix.
- Rollout: No creator data was modified.

## 2026-10-31 - Verify Payment AD Rights column rollout
- What: Confirmed the connected Supabase project exposes `public.influencers.payment_ad_rights` as nullable `text`; the existing Payment frontend/API path is wired to read and write it.
- Verification: Read-only `information_schema.columns` query returned the expected column; no creator rows or schema objects were modified.
- Rollout: The SQL is applied in the connected database. Deployment still requires the normal human-approved push process.

## 2026-10-31 - Add single-column Payment AD Rights rate
- What: Added optional Payment AD Rights Rate and Number of Months inputs with immediate read-only total calculation. The server validates and stores one canonical text value such as `100*12=1200` through the existing Payment save route, and rehydrates the pair when Payment is reopened.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `backend/sql/add_creator_payment_ad_rights.sql.tmp`, `README.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Core Payment normalization/save tests and focused frontend Payment tests pass; syntax and diff checks pass.
- Rollout: Apply the manual SQL artifact in Supabase before saving the new field. No live SQL, deployment, or push was performed.
- Commit(s): pending in working tree

## 2026-10-31 - Roll back unapplied Payment AD Rights plan
- What: Removed the unapplied Payment AD Rights calculator, readiness endpoint, schema artifact, cost integration, and Founder Approval First Quote breakdown. Existing creator workflow and Payment/Execution behavior were preserved.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `README.md`, `PROJECT_BRAIN.md`
- Verification: Production files contain no remaining references to the rolled-back feature; focused influencer tests pass with only the obsolete plan-specific test cases skipped.
- Rollout: No SQL was applied and no deployment or push was performed.
- Commit(s): pending in working tree

## 2026-10-30 - Require communication evidence for Approach
- What: Made the Approach communication upload mandatory in the form and the protected API. Saving an Approach without at least one screenshot or supporting file now shows a clear validation error.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Reviewed the browser and API validation paths; no tests were run.
- Commit(s): pending in working tree

## 2026-10-30 - Verify creator rejection SQL rollout
- What: Read-only checked the configured Supabase `public.influencers` schema after the user reported applying the rejection migration. Confirmed all rejection/status columns, the rejection-source check constraint, rejecting-employee foreign key, and rejected-filter index exist.
- Files: `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Direct Postgres metadata queries using the system certificate store; no rows or schema objects were changed.
- Rollout: Rejection schema is present in the configured Supabase project.
- Commit(s): pending in working tree

## 2026-10-30 - Add team and workflow filters to Creator List
- What: Added Social/Marketing and completed Approach/Negotiation/Execution/Payment filters to the Creator List. They combine with existing status filters and search across all creator pages.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Reviewed filter matching and paginated loading paths; no tests were run.
- Rollout: None.
- Commit(s): pending in working tree

## 2026-10-30 - Show saved rejection reasons on hover
- What: Rejected Creator List statuses now expose their saved reason in a hover tooltip and keyboard focus label. Creator List and partnership-table rejections prompt for a reason and persist it with rejection audit details.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Reviewed the UI and persistence paths; no tests were run. The rejection audit migration was not applied to Supabase.
- Rollout: Apply `backend/sql/add_creator_rejection_details.sql.tmp` manually before using rejection actions.
- Commit(s): pending in working tree

## 2026-10-30 - Show rejected creators in the Creator List filter
- What: Restored the Rejected filter and kept rejected creators visible in the main Creator List at the bottom. Rejected rows now use a light-red background and display Rejected status with the saved reason available as a tooltip.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Creator List/filter tests: 2 passed; Node syntax checks; `git diff --check`.
- Commit(s): pending in working tree

## 2026-10-30 - Route Founder Approval rejections into Rejected creators
- What: Founder Approval Reject now requires a reason and persists the creator as declined with founder rejection audit details. The Creator List refreshes immediately so the creator appears under Rejected rather than returning to Negotiation.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Reviewed the changed route/service/UI flow and migration dependency; no tests were run. The rejection audit migration was not applied to Supabase.
- Rollout: Apply `backend/sql/add_creator_rejection_details.sql.tmp` manually in Supabase before using Founder Approval rejection with this code.
- Commit(s): pending in working tree

## 2026-10-30 - Prepare rejection audit fields migration
- What: Prepared a manual Supabase migration adding rejection reason, timestamp, rejecting employee, rejection source, and a partial declined-status index. The existing `quotation_status` remains the accepted/declined filter field.
- Files: `backend/sql/add_creator_rejection_details.sql.tmp`, `docs/WORKLOG.md`
- Verification: Reviewed against the existing `public.influencers` schema. SQL was not executed and no live data was changed.
- Commit(s): pending in working tree

## 2026-10-30 - Add Creator Decision Status gate to Creator List
- What: Added a Decision Status column between Saved At and Approach. New creators show Accept/Reject actions; accepting enables Approach, while rejected creators are removed from the Creator List. Existing creators with a saved Approach remain usable for backward compatibility. The frontend reuses the existing persisted `quotation_status` endpoint; backend enforcement remains a follow-up.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Creator List/decision/Approach frontend tests: 5 passed; Node syntax checks; `git diff --check`.
- Commit(s): pending in working tree

## 2026-10-30 - Prefill Payment Terms from Execution advance
- What: Payment Terms now starts with a system-generated `<advance percentage>% Advance Given` line based on Execution advance divided by the accepted creator quotation. Users can append the remaining payment terms in the same editable textbox, and saved terms are preserved.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Payment and editable Execution frontend tests: 2 passed; Node syntax checks; `git diff --check`.
- Commit(s): pending in working tree

## 2026-10-30 - Allow Execution and Payment details to be completed later
- What: Product Reached Date, Execution Link, and Delivery Cost are optional when saving Execution. Saved Execution and Payment forms remain editable, and existing contract/invoice files are reused when no replacement is uploaded. Payment Terms is optional and can be filled later.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused influencer frontend, core, and API tests; Node syntax checks; `git diff --check`. No live database writes or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Add multi-file communication uploads to Approach
- What: Added one drag-and-drop/file-picker area after Approach date and Approached Via. Staff can stage multiple screenshots or supported communication documents, remove staged files before saving, and reopen saved files as creator-scoped signed links. The backend uploads up to 50 files (20 MB each) to the existing private creator bucket and stores metadata on the creator row; the additive JSONB migration remains manual and unapplied.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/add_creator_approach_communication_files.sql.tmp`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`; `node --check services/influencerCore.js`; influencer frontend tests: 27 passed; influencer core tests: 15 passed; influencer API tests: 7 passed; `git diff --check`. No live database or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Link Payment contract to Execution contract
- What: Removed the second Signed Contract upload from Payment. Payment now displays and reuses the contract saved in the single canonical `execution_contract_path` column, and only the invoice is uploaded during Payment save. Existing Payment contract preview requests resolve that same Execution document.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`; `node --check services/influencerCore.js`; influencer frontend tests: 27 passed; influencer core tests: 16 passed; influencer API tests: 7 passed; `git diff --check`. No live database writes or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Show Ad Rights status in Founder Approval
- What: Added an Ad Rights column beside First Quote in Founder Approval and Accepted Deals. The status reads the saved Supabase `ad_rights_total` from each creator and displays Yes for a positive total or No otherwise, with a first-quote fallback when the total is null.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Influencer frontend tests: 28 passed; `node --check server.js`; `node --check services/influencerCore.js`; `git diff --check`. No database writes or SQL changes were needed because the existing creator listing already returns the saved Approach quote totals.
- Commit(s): pending in working tree

## 2026-10-30 - Keep Founder Approval history popover below its row
- What: Fixed the negotiation-history popover shown from Founder Approval. It previously opened upward and covered the top/header information; it now opens below the history indicator so the Founder Approval content remains visible.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Influencer frontend tests: 28 passed; `node --check server.js`; `node --check services/influencerCore.js`; `git diff --check`.
- Commit(s): pending in working tree

## 2026-10-30 - Keep Founder Approval visible for creator-access staff
- What: Users with explicit Instagram Creator Access can use the creator workflows and Accepted Deals view. Founder Approval remains visible to them but is disabled with a Founder-only explanation; the existing Admin-only backend count, confirmation, rejection, and founder dashboard protections remain unchanged.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused frontend access tests pass 3/3; influencer API tests pass 7/7; `node --check server.js`; `node --check services/influencerCore.js`; no live database or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Verify and repair creator workflow documentation and gating
- What: Reviewed the current creator workflow implementation and documentation, corrected README claims that still described Payment as frontend-only, fixed Payment-stage gating so it cannot open before Execution is saved, and fixed Execution document-preview completion checks to use the correct selected creator state. Updated stale creator tests to the current 30%-of-creator-cost and IST date semantics.
- Files: `frontend/influencer-followup.html`, `README.md`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Full backend suite: 130 passed, 0 failed, 2 skipped; creator-focused suite: 40 passed, 0 failed; `node --check server.js`; `node --check services/influencerCore.js`; `git diff --check`. No live database or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Verify Influencer tab test health
- What: Ran the influencer frontend and API/core/schema/workflow tests plus backend syntax checks. API/auth/core coverage is healthy; the remaining failures are frontend harness drift around the recent workflow/payment refactor, with one shared stale assertion still expecting company-total-cost minus advance instead of accepted-creator-quote minus advance.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `docs/WORKLOG.md`
- Verification: Frontend suite: 20 passed, 6 failed; API/core/schema/workflow suite: 20 passed, 1 failed, 2 skipped; `node --check server.js`; `node --check services/influencerCore.js`. No live database or deployment actions.
- Commit(s): pending in working tree

## 2026-10-30 - Fix User Management table layout
- What: Reworked the User Management table so its 19 permission/account columns keep readable widths instead of collapsing into vertically stacked header letters. Desktop users can scroll the table horizontally, while the existing responsive card layout remains active on smaller screens; workspace/report access values now render as compact chips.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `users.html` inline script syntax check, `node --test test/sessionGuard.test.js`, and `git diff --check`.
- Commit(s): pending in working tree

## 2026-10-30 - Make Creator List global
- What: Changed Creator List to load creators across Social and Marketing, starting with the 10 most recently saved records ordered by Supabase `created_at desc, id desc`. Additional records are loaded one page at a time with the bottom Next page button, rather than reusing whichever team/all scope was last loaded by another panel.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused global Creator List and workflow-filter tests pass; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-30 - Add Founder Approval request badge
- What: Added an Admin-only Founder Approval notification badge. Pending Founder decision requests make the button glow red and display their live count; the count refreshes after a request is created, accepted, or rejected.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Founder Approval badge test passes; backend syntax checks and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-30 - Rename Founder approval queue
- What: Renamed the Admin-only Ongoing Deal approval queue to Founder Approval, matching its actual purpose: accepting or rejecting pending negotiated-rate requests. Its existing data, access control, and actions are unchanged.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-30 - Add secure creator contract and Payment document previews
- What: Replaced the misleading saved file-picker state with clickable preview cards for the Execution contract plus Payment Contract and Invoice. Image uploads load as thumbnails; other formats show a document card. Opening a card obtains a short-lived, creator-scoped signed Supabase Storage URL through the authenticated backend.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Payment frontend test passes; backend syntax checks and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-30 - Load previously saved creators during Add Creator
- What: Added an authenticated Instagram-username lookup for Add Creator. If the username from the profile URL already exists in Supabase, the form automatically loads the saved details, switches to Edit Creator, and prevents creating a duplicate. Existing follow-ups remain attached to the saved creator; new follow-ups should be added from the Creator List.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: The focused saved-creator lookup frontend test passes; backend syntax checks and `git diff --check` pass. One older creator-save test retains an unrelated date-input expectation mismatch.
- Commit(s): pending in working tree

## 2026-10-30 - Connect Creator Payment tab to Supabase
- What: Connected the Payment tab to protected `PATCH /api/influencers/:id/payment`. The form uploads the signed contract and invoice to the existing private Storage bucket and saves the three requested text/date values on the existing `influencers` row. Contract, contract date, payment terms, unpaid-payment date, and invoice are required in the UI; saved records reopen read-only and workflow completion is rebuilt from Supabase values.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Node syntax checks and `git diff --check` pass; focused frontend Payment test added/run after completion. SQL was not executed by the agent; the user applied the nullable columns in Supabase.
- Commit(s): pending in working tree

## 2026-10-30 - Add creator workflow filter
- What: Added a visible Creator List workflow filter with an actionable view that hides creators with recorded payments, ongoing deals, or rejected quotation decisions. Ongoing means Approach is complete while Negotiation or Execution remains incomplete; Payment status does not change that classification. The filter also supports viewing each individual status and loads remaining creator pages before applying filtered results.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused `Creator List can hide paid` frontend test passes; `git diff --check` passes. The broader influencer frontend file still has four unrelated pre-existing failures.
- Commit(s): pending in working tree

## 2026-10-29 - Prioritize Creator Follow-ups first paint
- What: Changed Creator Follow-ups startup so the first creator page and count load before metrics, negotiation, chat-directory, and follow-up hydration requests. Secondary data now loads in the background, and follow-up priming waits until the relevant list/dashboard is opened.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes; local service remains available at `http://localhost:5000`.
- Commit(s): pending in working tree

## 2026-10-29 - Restrict Creator Follow-ups to Instagram Creator Access
- What: Applied `instagramCreatorAccess` to the Creator Follow-ups page route and its static fallback, so only users granted that access can enter and use the portal. Existing Admin and creator workflow permissions remain enforced inside the page.
- Files: `backend/server.js`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Node syntax check and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Move creator navigation outside the hero card
- What: Moved Add Creator, Creator List, Ongoing Deal, Accepted Deals, and Declined below the Instagram partnerships card while keeping them in one horizontal row.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Reduce workflow arrow and status-circle sizes
- What: Reduced the workflow navigation arrows and Creator List cross circles by 10% while preserving their positions and interactions.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Replace Payments with Accepted Deals
- What: Replaced the disabled Payments button with an Admin-only Accepted Deals panel. It reuses the Ongoing Deals table structure, filters Founder-accepted deals, and displays Accepted status while preserving the same rate, stage, history, and creator details.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Add Admin accept and reject actions to Ongoing Deals
- What: Added Admin-only Accept and Reject actions in Ongoing Deals. Accept approves the displayed rate and unlocks Execution; Reject clears the pending approval and returns the creator to Negotiation. Above-limit requests sent to Anshul Sir follow the same review actions.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/server.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Node syntax checks and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Restrict and clarify Ongoing Deals
- What: Limited Ongoing Deals access to Admin users, moved Accepted Rate before Accepted Stage, and colored the shown rate green at or below the 30% limit or red above it.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Add Send to Anshul Sir to quotation round actions
- What: Added Send to Anshul Sir beside Accepted and Re-Negotiate in the Negotiation quotation-round Action column. It activates for quotations above the Highest Closing Rate and sends the request to Ongoing Deals for review.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Show Execution Remaining as Payment Unpaid Balance
- What: Payment now fills Unpaid Balance directly from the saved Execution `execution_remaining` value and keeps it read-only. The duplicate calculated Unpaid Balance field was removed.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Record the Execution save date for paid advances
- What: When Execution has a saved Advance value, Payment now fills Date of Advance from the persisted Execution save timestamp and keeps that date read-only. This uses the existing `execution_advance` and `execution_saved_at` fields.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Reuse Execution advance in Payment
- What: Payment now displays Amount Paid (Advance) from the creator's saved Execution `execution_advance` value and keeps the field read-only, so both stages use the same existing Supabase column.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Extend the workflow through Payment and surface Anshul requests
- What: Made Payment Terms an editable text field, added Payment to the dialog arrow sequence after saved Execution, and added requests sent to Anshul Sir to Ongoing Deals for Founder review.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Align company-cost fields in a symmetric grid
- What: Made Total Cost to Company use the same label and input structure as Product Cost, Creator Cost, and Delivery Cost, creating a balanced two-by-two layout.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Label company cost and restrict creator advance
- What: Renamed the Execution total to Total Cost to Company. Advance and Remaining now clearly apply to the accepted creator quotation, with Remaining calculated as Creator Cost minus Advance and Advance required to be lower than Creator Cost.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Base creator payment amounts on accepted quotation
- What: Kept Company Total Cost as product + accepted creator quote + delivery, while Execution Advance and Remaining now use only the accepted quotation. Added the accepted quotation and an automatically calculated unpaid balance to the frontend-only Payment form.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-29 - Add frontend Payment stage after Execution
- What: Added a Payment dialog with contract and invoice uploads, contract and payment dates, advance and unpaid amounts, and an Advance + Unpaid terms display. The Creator List Payment stage opens after Execution and saves entered values in page memory only; no backend connection was added.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Make workflow close control a contained square
- What: Kept the × readable while reducing only the close-button box to a small square and reserving right-side header space to prevent clipping.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow frontend test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Reduce workflow dialog close-button footprint
- What: Reduced the top-right close-button area to 24px and matched the workflow header column so the × remains fully visible without crowding the dialog edge.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow frontend test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Prevent horizontal overflow in workflow forms
- What: Contained the Approach, Negotiation, and Execution dialogs within the viewport and removed horizontal scrolling from their quote and negotiation tables. Long controls can wrap within their cells instead.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Creator workflow panel test passes; `git diff --check` passes. An unrelated existing negotiation test still reports its stage-navigation assertion failure.
- Commit(s): pending in working tree

## 2026-10-29 - Further slim workflow arrows
- What: Reduced the workflow arrow visual thickness by another 25% while preserving the arrow button size, position, and behavior.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow frontend test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Slim workflow arrows
- What: Reduced the workflow arrow visual thickness by 25% while preserving the arrow button size, position, and behavior.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow frontend test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Make Creator List and Ongoing Deal mutually exclusive
- What: Opening Creator List now closes Ongoing Deal, while opening Ongoing Deal continues to close Creator List, so only one panel can be open at a time.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Creator List frontend test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Match workflow arrows to reference shape
- What: Replaced the small boxed workflow controls with large solid black SVG left/right arrows matching the supplied reference image. They remain at the top and retain the same disabled opacity and stage-gated behavior.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow navigation tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Match Creator List table header sizing
- What: Updated Creator List table headers to use the Founder Dashboard table-header typography: 11px, 800 weight, and matching letter spacing.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused Creator List frontend test and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Match shared portal typography
- What: Updated Creator Follow-ups to use the same `Segoe UI`, `Inter`, Arial fallback stack and 13px base sizing used by the Report and Founder Dashboard visual system.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Align workflow dialog top offsets
- What: Set Approach, Negotiation, and Execution dialogs to open from the same 2 cm top offset with a shared viewport-aware maximum height, keeping the form start aligned across stage switches.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow frontend tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Fix stable workflow arrow positions
- What: Kept workflow arrows in a fixed top header grid beside each stage dialog so their screen positions stay consistent when switching between Approach, Negotiation, and Execution while leaving the form content unobstructed.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused workflow navigation tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Restore Supabase connectivity for login
- What: Diagnosed the local login 500 as the Node process being unable to reach Supabase (`fetch failed`, `EACCES`) while loading `employee_users`. Restarted the Express service with network access enabled.
- Files: `docs/WORKLOG.md`
- Verification: `/health` returns 200 and a deliberately invalid login now returns 401 instead of 500. No live data was changed.
- Commit(s): pending in working tree

## 2026-10-29 - Add workflow arrow navigation
- What: Added left/right arrows beside the Approach, Negotiation, and Execution dialogs. Right navigation advances only after the current stage is complete; left navigation returns to the previous available stage. Arrows remain visible but are faded and disabled when navigation is unavailable.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused workflow navigation tests and `git diff --check` pass. No live data changed.
- Commit(s): pending in working tree

## 2026-10-29 - Derive Execution Creator Cost from accepted quotation
- What: Made the Founder-approved `accepted_quotation_price` the only source of Execution Creator Cost. The frontend no longer reads or submits `execution_creator_cost`; the backend derives it for total/remaining calculations and no longer writes that duplicate column. The SQL artifact no longer adds or constrains the unused duplicate column, while any already-applied column remains untouched.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/add_creator_execution_columns.sql.tmp`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Execution normalization/save/read-only frontend tests and `git diff --check` pass. No live database mutation was performed.
- Commit(s): pending in working tree

## 2026-10-29 - Arrange Creator Follow-ups actions horizontally
- What: Changed Add Creator, Creator List, Ongoing Deal, Payments, and Declined from a vertical stack into equal-width buttons spanning the Creator Follow-ups card. Small screens use a balanced two-column layout, and Creator List active-state behavior is preserved.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused creator-directory frontend test and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Polish Negotiation decision actions
- What: Restyled the Negotiation decision controls with a green in-range action, amber above-limit action, stronger spacing, rounded surfaces, hover feedback, disabled states, and mobile stacking. Workflow behavior and labels remain unchanged.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused Negotiation frontend tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Refine quotation-round statuses
- What: Renegotiated quotation rounds now display “Re-Negotiated.” Accepted rounds show a green Accepted button directly, without a duplicate status badge below it.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Negotiation frontend tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Align Negotiation rate fields
- What: Placed First Quote, Highest Closing Rate, and Negotiated Rate in one three-column row in the Negotiation form. The row remains responsive and stacks on small screens.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Negotiation frontend tests and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-29 - Reopen completed Approach and Negotiation read-only
- What: Completed Approach records now reopen with their saved fields, quote rows, totals, and save timestamp visible but all inputs, add-row controls, and save actions disabled. Founder-confirmed Negotiation records now reopen with the negotiated rate and full quotation-round history visible but locked, including quotation actions; cancel/close navigation remains available. New or still-pending stages remain editable.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Creator frontend workflow tests pass for the completed-stage read-only behavior; the full focused frontend file has one unrelated pre-existing date assertion failure in the Add Creator save test. No live data or Supabase schema was changed.
- Commit(s): pending in working tree

## 2026-10-29 - Build frontend Payments execution form
- What: Replaced the lightweight Payments view with a frontend-only form for negotiation close date, signed contract upload (`.jpg`, `.jpeg`, `.png`, `.pdf`, `.docx`), multi-select Products to Dispatch with temporary local product adding, Tracking Link, DD/MM/YY execution/product-reached dates, Execution Link, Advance/Remaining terms, and Product/Creator/Delivery/Total Cost calculation. The hero Payments button opens the form; drafts are held in page memory only until Supabase is connected.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Payments form opening, product selection, automatic Total Cost and Remaining calculations pass; focused frontend test and `git diff --check` pass. No backend or Supabase change was made.
- Commit(s): pending in working tree

## 2026-10-29 - Format Ongoing Deal negotiation history
- What: Reworked the Accepted Rate `i` hover card into a compact stacked history matching the provided reference: Initial Negotiated Rate, each quotation on its own aligned row, formatted amounts, and explicit `Re-Negotiated`/`Accepted` statuses. No backend or Supabase change was required.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Ongoing Deal negotiation-history test passes and `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Add Ongoing Deal negotiation history tooltip
- What: Added a small `i` button beside Accepted Rate in Ongoing Deals. Hovering or focusing it shows the Initial Negotiated Rate followed by each quotation round and its Pending, Re-Negotiate, or Accepted status. No backend or Supabase change was required.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Negotiation/Ongoing Deal test passes, including the displayed history text; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-29 - Move Founder approvals to Ongoing Deal
- What: Made the hero `Ongoing Deal` button open the Founder approval queue. It lists every creator awaiting confirmation with Instagram/team/handler, First Quote, 30% limit, accepted stage and rate, request time, and status; admins receive `Accept Deal`, while other users see the waiting state. The confirmation action was removed from Founders Dashboard Status(Creators), making Ongoing Deal the single approval location. In-range `OK to Proceed` rates now also wait for Founder acceptance (stored as accepted stage 1), exactly like accepted Second/Fourth/later quotation rounds. Execution stays locked until the protected founder-confirmation route succeeds; Payment stays locked. No schema change or live creator write was made.
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused backend/frontend tests pass for in-range and later-round approval requests, Ongoing Deal detail rendering, admin acceptance, and post-confirmation Execution access; syntax checks pass.
- Commit(s): pending in working tree

## 2026-10-28 - Require Founder confirmation before Execution
- What: Changed quotation-round Accept into a pending Founder approval instead of completing Negotiation or unlocking Payment. The accepted round and amount are persisted as `awaiting_founder_confirmation`; Founders Dashboard Status(Creators) shows the amount and an admin-only `Confirm Execution` action. A protected founder-confirmation route revalidates the accepted amount against 30% of the saved First Quote, records `founder_confirmed`, completes Negotiation, and unlocks Execution. Payment remains locked. No new table or column is required, and no live SQL or creator write was performed during verification.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused backend and frontend tests pass for pending approval, admin confirmation, ceiling enforcement, pre-confirmation lock, post-confirmation Execution access, and saved-state reload; server syntax and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-28 - Connect creator workflow Negotiation persistence
- What: Added protected `PATCH /api/influencers/:id/negotiation`, server-side validation against 30% of the saved Approach quotation, JSONB round validation, and persistence for Negotiated Rate, decisions, next actions, accepted quotation, completion state, timestamp, and Payment availability. The frontend now saves OK to Proceed, Send Request to Anshul Sir, Re-Negotiate, and Accepted actions and hydrates the Negotiation history and Payment access from Supabase-backed creator rows after reload. No SQL was executed and no creator record was written during verification; the user reports manually adding the prepared columns.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Core Negotiation validation/persistence test, full inline quotation flow test, and saved-column reload test pass; `node --check` passes for the service and server; the restarted local service listens on port 5000 and the new route returns the expected authenticated 401 without a session; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Prepare creator workflow Negotiation columns
- What: Added a manually applied `.tmp` migration that extends the existing `public.influencers` table with Negotiated Rate, decision/next-action, JSONB quotation rounds, accepted quotation, completion timestamp/state, and Payment availability fields. The migration creates no new table and includes guarded constraints plus a postflight column query. No SQL was executed against Supabase.
- Files: `backend/sql/add_creator_workflow_negotiation_columns.sql.tmp`, `docs/WORKLOG.md`
- Verification: Migration reviewed against the current frontend state shape and existing creator schema conventions; `git diff --check` passes. Live rollout remains manual.
- Commit(s): pending in working tree

## 2026-10-28 - Remove quotation-round rejection action
- What: Removed the Rejected button and its warning path from Negotiation quotation rounds. Each round now offers only Accepted or Re-Negotiate, with Re-Negotiate adding the next quotation row inside the same long Negotiation form. No backend, Supabase, or live-system change was made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Negotiation interaction test passes through the Second-to-Third quotation and acceptance flow; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Repair Creator List clicks and inline negotiation history
- What: Removed stale quotation-dialog listener registration that stopped the page script before its main click handlers were attached. Moved the quotation-round history out of Add Creator and into the existing Negotiation form, after its rate fields and complete decision/escalation controls. Renegotiate now extends the same scrolling dialog downward without closing or opening a second dialog. Existing quotation history is restored in the same long form when Negotiation is reopened. No backend, Supabase, or live-system change was made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: The served page returns HTTP 200; focused interaction tests pass for Creator List open/close and the full inline Second/Third quotation flow through acceptance and Payments; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Add repeatable negotiation quotations
- What: Added the `PICS/04.png` quotation-round flow. Renegotiate opens a Second Quotation table; Re-Negotiate adds Third, Fourth, and later quotation rows; Rejected shows the higher-rate prompt and can continue to the next quotation. Accepted is enabled only when the quotation is less than or equal to 30% of the First Quote. Accepted quotations make the creator's Payments stage available and open a lightweight Payments view. The quotation-round state remains frontend-only; no Supabase schema or live database change was made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Negotiation test passes, including Second-to-Third quotation, ceiling enforcement, Rejected/Renegotiate, Accepted, and Payments view paths.
- Commit(s): pending in working tree

## 2026-10-28 - Add higher-rate negotiation actions
- What: Made the higher-than-closing-rate action open two follow-up choices: `Send Request to Anshul Sir` and `Renegotiate`. Renegotiate returns focus to the rate field; sending the request records the escalation in the active frontend workflow state. No Supabase schema or live database change was made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Negotiation frontend test passes, including escalation and renegotiation paths.
- Commit(s): pending in working tree

## 2026-10-28 - Add Negotiation rate decision form
- What: Added the Negotiation workflow dialog. It reads the saved Approach First Quote, calculates Highest Closing Rate as 30% of that quote, and enables `OK to Proceed` only when Negotiated Rate is lower or `Negotiated rate higher than closing Rate` only when it is higher. Equal rates leave both actions disabled. The decision is currently held in the active page session; no Supabase schema or live database change was made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Full frontend suite passes 16/17 including the new Negotiation test. The remaining failure is the existing unrelated jsdom `contacted_at` date-input assertion; `node --check server.js` and `git diff --check` pass.
- Commit(s): pending in working tree

## 2026-10-28 - Restore local login connectivity
- What: Diagnosed the local "Login failed due to a server error" response. The route and environment variables were present, but the restricted local Node process could not connect to Supabase and logged `fetch failed` with `EACCES` while loading `employee_users`. Restarted the existing backend on port 5000 with network access enabled.
- Files: `docs/WORKLOG.md`
- Verification: A read-only diagnostic login now reaches Supabase and returns the expected `401 Invalid email or password`; the corrected backend is listening on `http://localhost:5000`.
- Commit(s): pending in working tree

## 2026-10-28 - Remove Approach quoted price
- What: Removed Quoted Price from the Approach form and persistence payload. The First Quote calculation and read-only Quotation remain the only quote total shown for Approach. The pending `.tmp` migration no longer adds the unused Approach quoted-price column; any already-created legacy column is left untouched.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `backend/sql/add_approach_fields.sql.tmp`, `docs/WORKLOG.md`
- Verification: Focused frontend and backend tests pending final check.
- Commit(s): pending in working tree

## 2026-10-28 - Connect Approach persistence
- What: Added the authenticated `PATCH /api/influencers/:id/approach` flow. The backend validates Approach fields, normalizes Whatsapp/Call/Email, calculates Video Total, AD Rights Total, and Quotation, then updates the existing creator row in Supabase. The frontend now waits for the API response before marking Approach complete and reloads saved values from Supabase-backed creator data.
- Files: `backend/services/influencerCore.js`, `backend/server.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend core tests pass 10/10; focused frontend Approach persistence test passes; `node --check server.js` passes; `git diff --check` passes. The full frontend suite remains 15/16 because of the existing unrelated jsdom `contacted_at` date-input assertion.
- Commit(s): pending in working tree

## 2026-10-28 - Prepare Approach schema migration
- What: Saved a manually-applied `.tmp` migration for Approach form fields, First Quote JSON data, quote totals, and Quotation on the existing `public.influencers` table. No SQL was executed against Supabase.
- Files: `backend/sql/add_approach_fields.sql.tmp`, `docs/WORKLOG.md`
- Verification: Migration file reviewed; live Supabase was not modified.
- Commit(s): pending in working tree

## 2026-10-28 - Add Approach form UI
- What: Connected the Approach status control in Creator List to a form for Concept of Idea, Concept Link, Script Link, Quoted Price, optional Remarks, required Approach date, required Approached Via selection (Whatsapp, Call, or Email), and a repeatable First Quote table. Video 1 cost is required; more video rows and Ad Rights records can be added optionally. The two overall fields, Video Total and AD Rights Total, appear inside the same quote table footer under their related columns, with a read-only numeric Quotation field below them equal to their sum.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused creator directory/Approach interaction test passes; `git diff --check` passes. The full frontend suite remains 15/16 because of the existing unrelated jsdom `contacted_at` date-input assertion.
- Commit(s): pending in working tree

## 2026-10-28 - Add creator workflow status controls
- What: Added red circled cross controls under Approach, Negotiation, Execution, and Payment for every creator. The stage order is represented in the UI: Approach is available first, and later stages remain disabled until all prior stages are complete; no workflow data is persisted yet.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Creator List interaction test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Add delete action to creator editor
- What: Added a permission-aware Delete Creator button to the bottom of the Edit Creator dialog. It reuses the existing confirmation and delete API flow, removes the row from the visible Creator List, and closes/resets the dialog after successful deletion.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused Add Creator dialog test passes; `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Add clean Creator List panel
- What: Wired the visible Creator List button to a clean summary panel showing Name (linked to the Instagram profile), Instagram Username, Handled By, Saved At, empty Approach/Negotiation/Execution/Payment workflow columns, and a permission-aware Edit action. The existing hidden creator workspace remains mounted, with current team pagination and edit dialog logic reused for the new panel.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests pass 15/16; the remaining failure is the existing unrelated `contacted_at` date-input assertion. `git diff --check` pending final check.
- Commit(s): pending in working tree

## 2026-10-28 - Prepare manager contact persistence
- What: Verified the live Supabase project has `creator_team` and both team RPCs, so Social/Marketing values are ready to persist as uppercase values. Added manager contact/email normalization, base-schema columns, and a separate manually-applied migration that updates the create RPC; no live SQL was executed.
- Files: `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_manager_contacts.sql.tmp`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Read-only live schema/RPC check confirmed `creator_team` and team RPC support; manager columns/RPC mappings are absent. Focused frontend tests pass 15/16 with the existing unrelated `contacted_at` assertion; backend service tests not run. `git diff --check` pending final check.
- Commit(s): pending in working tree

## 2026-10-28 - Simplify creator profile form
- What: Reordered Creator Handled By before Creator Name, added required Contact No and Email plus optional Manager Contact No and Manager Email, and hid Highest Reel Views, Audience Location, and the complete First conversation / follow-up section while retaining their existing DOM and handlers for compatibility.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests pass 15/16; the remaining failure is the existing unrelated `contacted_at` date-input assertion. `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Add required creator profile fields
- What: Updated the Add Creator dialog with required Creator Handled By selection, Instagram profile URL and username, Social/Marketing team buttons, category and language dropdowns, custom-language entry, and required Previously Worked selection. Existing save/API logic remains in place; no Supabase or SQL changes were made.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests pass 15/16; the remaining failure is the existing unrelated `contacted_at` date-input assertion. `git diff --check` passes.
- Commit(s): pending in working tree

## 2026-10-28 - Build compact creator partnership hero navigation
- What: Wrapped the existing creator workspace beneath the hero card in a visually hidden legacy container, then expanded the hero to the available page width and added a compact right-side vertical navigation stack for Creator List, Add Creator, Ongoing Deal, Payments, and Declined. Creator List keeps the existing directory toggle, and Add Creator opens the existing protected creator form; all other markup, IDs, forms, event handlers, and data/API logic remain mounted for reuse.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: `git diff --check`; focused creator frontend tests pass 15/16, with the existing unrelated `contacted_at` assertion still failing. Static checks confirm the full-width rule, compact hero rule, vertical action layout, and all four labels.
- Commit(s): pending in working tree

## 2026-10-27 - Simplify the Add Creator form
- What: Removed the separate Instagram username input from the Add Creator form; the username is derived from the required Instagram profile link so existing API/database behavior remains compatible. Renamed the assignment field to `Creator Handled By` and clarified its helper text.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed; focused frontend tests pass 15/16, with the existing unrelated `contacted_at` assertion still failing.
- Commit(s): pending in working tree

## 2026-10-27 - Fit creator tables to the available desktop width
- What: Removed the desktop table minimum widths that caused Founder and Team tables to occupy a narrow oversized canvas and require horizontal scrolling. Added balanced per-view percentage columns and compact action/editor sizing; small screens keep a controlled scroll fallback.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check`, Node syntax check, and the new table behavior remain covered; 15/16 focused frontend tests pass, with the existing unrelated `contacted_at` assertion still failing.
- Commit(s): pending in working tree

## 2026-10-27 - Refresh creator portal UI with shadcn-inspired styling
- What: Restyled only `influencer-followup.html` with a neutral shadcn-inspired visual system: aligned card surfaces, segmented workspace tabs, quieter borders/shadows, consistent control sizes, cleaner table tabs/headers, compact creator toolbars, and responsive dialog/table treatment. No workflow or API behavior changed.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check`, Node syntax check, and 15/16 focused frontend tests pass; the single failure is the existing unrelated `contacted_at` assertion.
- Rollout: Refresh the Creator Follow-ups page after deploying the existing Express service. No Supabase SQL changes are required.
- Commit(s): pending in working tree

## 2026-10-27 - Add Team to all Founder creator tables
- What: Added the saved creator team (`SOCIAL` or `MARKETING`) as a `Team` column in the Founder Dashboard's Accepted, Negotiate (Pending), and Status(Creators) tables. Adjusted Founder-only table widths to accommodate the additional column without changing Team Dashboard tables.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Added header coverage for all three Founder tables; the new table checks pass. `git diff --check` and Node syntax checks pass. The focused suite still has one unrelated existing `contacted_at` assertion failure.
- Commit(s): pending in working tree

## 2026-10-27 - Restrict Instagram Founders Dashboard to Admins
- What: Restricted the Instagram follow-up Founders Dashboard UI and its creator metrics/quotation APIs to `ADMIN` users. Non-admins remain able to use the Team Dashboard but cannot open the founder tab or call its protected endpoints.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerApi.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Added frontend and API access-control tests; both new access-control checks pass. `git diff --check` and Node syntax checks pass. The focused suite still has one unrelated existing `contacted_at` assertion failure.
- Commit(s): pending in working tree

## 2026-10-27 - Keep creator detail open until an outside click
- What: Clicking the same creator’s `i` button no longer collapses its follow-up and price-history details. Clicking elsewhere in the table or outside the table closes the open detail; selecting another creator switches the single open detail to that creator.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Updated Founder detail interaction test passes; `git diff --check` and Node syntax checks pass. The focused suite still has one unrelated existing `contacted_at` assertion failure.
- Commit(s): pending in working tree

## 2026-10-27 - Keep creator price history in one column
- What: Changed the compact creator price-history section to a single vertical column so entries remain easier to scan in sequence.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Compact expanded creator details
- What: Reduced vertical spacing in the creator status table without removing information. Follow-up fields now fit into a compact five-column row, price-history entries use two desktop columns, and mobile screens retain the stacked layout for readability.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` and Node syntax checks pass; existing focused frontend behavior remains covered by the creator dashboard tests.
- Commit(s): pending in working tree

## 2026-10-27 - Move Team Dashboard creator toggle to hero card
- What: Removed the duplicate Social/Marketing section-header creator buttons and placed one shared `Creators` toggle in the top-left of the Instagram partnerships hero card. It remains available in both Team Dashboard tabs, controls the same directory, and hides when the Founder Dashboard workspace is active.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Creator-button placement and Team Dashboard switching tests pass; `git diff --check` and Node syntax checks pass. The focused suite still has one unrelated existing `contacted_at` assertion failure.
- Commit(s): pending in working tree

## 2026-10-27 - Share the partnership table across Social and Marketing
- What: Replaced the separate Social negotiation table and Marketing accepted-only table with one shared Team Dashboard table. Both team tabs now expose Accepted, Negotiate (Pending), and Status(Creators), while the active team filter controls which creator rows appear.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: New shared-table test and the focused frontend suite pass for the changed behavior; the suite still has one unrelated existing `contacted_at` assertion failure. `git diff --check` and Node syntax checks pass.
- Rollout: Deploy/restart the existing Express service after review. No Supabase SQL changes are required.
- Commit(s): pending in working tree

## 2026-10-27 - Simplify creator follow-up expansion
- What: Reworked the Founder creator detail expansion into a calmer follow-up-only panel. It now shows all follow-up records and price history while hiding unrelated creator fields such as City and Decision updated.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Founder creator frontend test and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Resize creator history icon
- What: Reduced the price-history `i` control to approximately 35% of its prior size and enforced equal dimensions with a fixed square aspect ratio so the black icon remains circular.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Match creator history icon reference
- What: Restyled the Founder Dashboard price-history control to match `PICS/66.png`: a black circular button with a white italic serif `i`.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused Founder creator frontend test and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Compact Founder creator status view
- What: Renamed the Founder Dashboard creator-list tab to `Status(Creators)`, reduced the three partnership metric cards to a more compact footprint, and added an accessible `i` control beside each creator name that expands the available Creator/Founder/final price history inline.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Backend syntax check and focused frontend suite passed for the new behavior; 13 tests passed and one unrelated existing `contacted_at` assertion failed.
- Rollout: Deploy/restart the existing Express service and refresh the Founder Dashboard. No Supabase SQL changes are required.
- Commit(s): pending in working tree

## 2026-10-27 - Scope creators to Social and Marketing team tabs
- What: Added a persisted `creator_team` (`social` or `marketing`) to creator profiles. The shared Add Creator form assigns new profiles to the active Team Dashboard tab; Social and Marketing reload filtered creator lists, while the Founders Dashboard requests all creators. Existing profiles are prepared to default to Social.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_team.sql.tmp`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`, `node --check services/influencerCore.js`, focused core/frontend tests: 20 passed and one unrelated existing `contacted_at` assertion failed. No live SQL or deployment actions.
- Rollout: Apply `backend/sql/add_creator_team.sql.tmp` manually in Supabase with explicit authorization. Existing creators will be classified as Social by the backfill.
- Commit(s): pending in working tree
## 2026-10-27 - Share creator management across Team Dashboard tabs
- What: Made the existing creator directory and Add Creator workflow available from both Social Team Dashboard and Marketing Team Dashboard. The same search, profile view, follow-up history, edit, delete, and persistence path is reused.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`, `node --check services/influencerCore.js`, focused core/frontend tests: 19 passed and one unrelated existing `contacted_at` assertion failed. No live database changes.
- Commit(s): pending in working tree
## 2026-10-27 - Split Team Dashboard into Social and Marketing tabs
- What: Added Social Team Dashboard and Marketing Team Dashboard tabs. Social retains creator profiles, follow-ups, founder offers, and Creators List; Marketing shows accepted creators with the later-fill campaign fields.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`, `node --check services/influencerCore.js`, focused core/frontend tests: 19 passed and one unrelated existing `contacted_at` assertion failed. No live database changes.
- Commit(s): pending in working tree

## 2026-10-27 - Add shared accepted creator details
- What: Founder and Team acceptance now share the persisted quotation status so creators appear in both Accepted tabs. Team Accepted provides later-fill inputs for Active Ad Link, Domain, Language, and Active Time; Founder Accepted displays those saved values.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_accepted_details.sql.tmp`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check server.js`, `node --check services/influencerCore.js`, focused core/frontend tests: 19 passed and one unrelated existing `contacted_at` assertion failed. No live SQL or deployment actions.
- Rollout: Apply `backend/sql/add_creator_accepted_details.sql.tmp` manually in Supabase with explicit authorization before saving the later-fill fields.
- Commit(s): pending in working tree

## 2026-10-27 - Limit creator contact hover preview
- What: Scoped the contact information preview to the Contact button itself so it disappears as soon as the pointer leaves that button; the click-open contact dropdown remains separate.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Targeted CSS/source check and `git diff --check`; no live database changes.
- Commit(s): pending in working tree

## 2026-10-27 - Add creator contact actions
- What: Creators List Actions now contains Delete and Contact. Contact shows phone/email on hover and opens a small dropdown with clickable phone and email links; Instagram remains a hyperlink in its own column.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests executed; 12 passed and the same unrelated existing `contacted_at` assertion failed. No live database changes.
- Commit(s): pending in working tree

## 2026-10-27 - Link Instagram usernames in creator lists
- What: Made the Instagram value in both dashboard Creators List tables the clickable profile link, removed duplicate Instagram action buttons, and gave all five list columns equal 20% widths.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused creator frontend tests executed; 12 passed and the same unrelated existing `contacted_at` assertion failed. `git diff --check` passed; no live database changes.
- Commit(s): pending in working tree

## 2026-10-27 - Simplify creator list columns
- What: Updated the Founders Dashboard and Team Dashboard Creators List tables to show only No., Creator, Instagram, Decision, and Actions. Team list rows now expose profile/edit/delete actions instead of a placeholder.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Focused `node --test test/influencerFrontend.test.js` passed 12 tests; one unrelated existing creator-save assertion failed because `contacted_at` was `null` instead of the test's expected timestamp. No live database changes.
- Commit(s): pending in working tree

## 2026-10-27 - Audit frontend backend dependencies
- What: Audited all frontend pages and shared scripts against Express route registrations. All pages are backend-dependent; found the repeat-customer history loader using the wrong path/identifier contract.
- Files: `frontend/abc-workspace.html`, `frontend/js/premium-ux.js`, `frontend/js/chat.js`, `backend/server.js`, `docs/WORKLOG.md`
- Verification: Targeted `rg` route/call inventory and source comparison; no live database or deployment actions.
- Commit(s): pending in working tree

## 2026-10-27 - Match Team accepted and pending negotiation views
- What: Team Dashboard Accepted and Negotiate (Pending) tabs now derive their rows and counts from the same creator quotation statuses used by Founders Dashboard. Pending rows retain team response controls only when a founder offer exists.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation, focused Team Dashboard UI test, browser verification of matching tabs/counts, and `git diff --check` passed.
- Rollout: No database changes were applied.
- Commit(s): pending in working tree

## 2026-10-27 - Add three data views to Team Dashboard founder offers
- What: Added Accepted, Negotiate (Pending), and Creators List tabs to the Team Dashboard founder-offer area. The views reuse Founders Dashboard table information; the pending negotiation view keeps team accept/decline/counter-offer controls and only allows Quoted Price editing.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation, focused Team Dashboard UI test, browser verification of all three tabs, and `git diff --check` passed.
- Rollout: No database changes were applied.
- Commit(s): pending in working tree

## 2026-10-27 - Show Team negotiation table before backend rollout
- What: Kept the Team Dashboard negotiation table visible as a frontend preview even when Supabase negotiation-history storage is not yet enabled. The table now explains the rollout state and remains empty until live data is available.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation, focused Team Dashboard UI test, and `git diff --check` passed.
- Rollout: No database changes were applied.
- Commit(s): pending in working tree

## 2026-10-27 - Match Team negotiation table to Founders Dashboard
- What: Updated the Team Dashboard founder-offer table to use the same No., Creator, Instagram, Topic, Next Follow-Up, Quoted Price, Price from Founder, and Accept/Reject columns as Founders Dashboard. Only Quoted Price is editable; the founder offer is displayed read-only.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation, focused Team Dashboard UI test, backend creator/API tests, and `git diff --check` passed.
- Rollout: No database changes; the existing negotiation-history SQL remains unapplied and requires separate manual Supabase authorization.
- Commit(s): pending in working tree

## 2026-10-27 - Add team negotiation workflow and price history
- What: Added a Team Dashboard founder-offer table where Creator Access staff can accept the founder price, decline the creator, or submit a creator counter-offer back to Founders Dashboard. Founder and creator amounts append to JSONB price history; final accepted amount/time are stored separately and rendered in follow-up history.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/add_creator_negotiation_history.sql.tmp`, `backend/sql/create_influencer_tables.sql`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: Backend syntax checks, inline frontend JavaScript compilation, focused Team Dashboard UI test, creator core/API test suite, and `git diff --check` passed.
- Rollout: The new SQL remains unapplied; manual Supabase authorization is required.
- Commit(s): pending in working tree

## 2026-10-27 - Add a right-side Creators tab to Team Dashboard
- What: Collapsed the Team Dashboard creator directory behind a compact right-aligned Creators tab. It opens and closes the existing creator search, cards, and actions without changing their data flow; direct edit links open it automatically.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Team Dashboard directory test and inline frontend JavaScript compilation passed.
- Commit(s): pending in working tree

## 2026-10-27 - Show quoted prices as whole rupees
- What: Removed decimal places from quoted-price display in the Team Dashboard history, creator preview, and Founders Dashboard tables. Stored numeric values are unchanged; display rounds to the nearest rupee.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused frontend follow-up history test and inline frontend JavaScript compilation passed.
- Commit(s): pending in working tree

## 2026-10-27 - Compact creator follow-up history cards
- What: Reworked each Team Dashboard follow-up entry into a compact two-column summary, with tighter spacing and the delete action aligned beside the details. The layout becomes a single column on small screens.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused frontend follow-up history test and inline frontend JavaScript compilation passed.
- Commit(s): pending in working tree

## 2026-10-27 - Compact Team Dashboard creator actions
- What: Tightened the creator-card action controls into a compact grouped toolbar, reduced button height and spacing, shortened the history and follow-up labels, and made the toolbar fit cleanly across small screens.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused frontend follow-up history test and inline frontend JavaScript compilation passed.
- Commit(s): pending in working tree

## 2026-10-27 - Rename Creator Information to Team Dashboard
- What: Renamed the visible Creator Information workspace tab, accessible panel label, and related founder empty-state wording to Team Dashboard. Existing behavior remains unchanged.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Rename the creator founder workspace
- What: Renamed the visible creator workspace tab and its accessible label from Partnership Dashboard to Founders Dashboard. The existing internal route and behavior are unchanged.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Allow creator follow-up history to close
- What: Turned the Creator Information follow-up action into an accessible View/Hide toggle so an expanded creator history can be collapsed again.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused frontend follow-up history test and inline frontend JavaScript compilation passed.
- Commit(s): pending in working tree

## 2026-10-27 - Search saved creators
- What: Added a debounced Creator Information search field that matches creator names and Instagram usernames without case sensitivity. A search loads remaining creator pages before filtering, displays a matching count, and gives a clear no-results state.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation, the focused `node --test --test-name-pattern="Creator Information searches" test/influencerFrontend.test.js` check (passing), and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Synchronize negotiated next follow-up dates in history
- What: After a counter-offer saves in Negotiate, the open Creator Information history panel now reloads that creator's follow-ups. The same follow-up entry that supplied the quotation immediately shows its updated Next Follow-up date.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline frontend JavaScript compilation and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Delete individual creator follow-ups
- What: Added a confirmed Delete follow-up action to every saved follow-up in Creator Information. The protected endpoint checks Creator Access and deletes by both creator and follow-up ID, then refreshes the visible history and partnership cache.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerApi.test.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Backend and inline frontend JavaScript syntax checks, `node --test test/influencerCore.test.js test/influencerApi.test.js` (12 passing), and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-27 - Save the next follow-up with a founder counter-offer
- What: Made the Negotiate table's Next Follow-Up value editable. A founder must choose the next follow-up date when saving a Price from Founder counter-offer; the protected API updates both fields on the same follow-up record.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/services/influencerCore.js`, inline frontend JavaScript compilation, `node --test test/influencerCore.test.js` (5 passing), and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Define numeric founder price column
- What: Added `influencer_followups.founder_price` to the canonical fresh-install schema as a non-negative `numeric(12,2)` field. The existing additive migration already creates the same column for the current installation.
- Files: `backend/sql/create_influencer_tables.sql`, `backend/sql/add_founder_price_to_followups.sql.tmp`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed. No live SQL or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Simplify Instagram creator actions
- What: Removed Details and Edit from the Partnership Dashboard Creators List actions. The table now shows only Instagram and Delete; Creator Information cards retain profile editing.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Add founder price to negotiations
- What: Added a founder-only Price from Founder editor to the Negotiate tab. The value is saved per follow-up through a protected API route and prepared as an additive `influencer_followups.founder_price` migration. The SQL remains unapplied because Supabase changes require separate explicit authorization.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/add_founder_price_to_followups.sql.tmp`, `docs/WORKLOG.md`
- Verification: Backend and inline frontend JavaScript syntax checks plus `git diff --check` passed. No live SQL or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Highlight pending negotiation count
- What: Made the Negotiate (Pending) count badge red with white text, a stronger glow, and a subtle pulse when pending creators exist. Reduced-motion users receive the same red emphasis without animation.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Route creators with follow-ups to negotiation
- What: Creators with saved follow-up history now appear in the Negotiate (Pending) tab unless they already have an explicit Accepted or Declined decision. Saving a new follow-up switches directly to that tab; existing follow-ups are included after the dashboard loads their history.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed. No backend, database, or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Remove engagement rate from creator contract
- What: Removed Engagement Rate from the Creator Information form, edit flow, saved profile payload, creator-card details, backend normalization, creator-table SQL, and isolated schema test. Prepared a separate drop-column migration for the existing Supabase installation.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerTables.test.js`, `backend/sql/remove_engagement_rate_from_influencers.sql.tmp`, `docs/WORKLOG.md`
- Verification: Backend and inline frontend JavaScript syntax checks plus `git diff --check` passed. No database or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Remove creator storage notice
- What: Removed the creator storage informational notice from the Creator Information page; save and error handling remain unchanged.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Add creator card editing and compact layout
- What: Added an Edit button to Creator Information cards for users with Instagram Creator Access. Reduced card spacing and changed the visible creator details to a three-column compact grid so more cards fit on screen.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed. No backend, database, or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Organize partnership tables
- What: Improved Partnership Dashboard table organization with serial numbers, per-tab column sizing, fixed action spacing, clearer row alignment, and responsive horizontal scrolling for narrow screens. Accepted, Negotiate, and Creators List now use matching structured layouts.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed. No backend, database, or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Reorder creator workspace tabs
- What: Swapped the top-level tab positions so Partnership Dashboard is on the left and Creator Information is on the right, while Creator Information remains the default view.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Prevent creator tab layout shift
- What: Reserved vertical scrollbar space on the Creator Follow-ups page so switching between Creator Information and Partnership Dashboard no longer shifts the centered hero content horizontally.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Label creator cards plainly
- What: Changed the creator card serial label from “S. No.” to “Creator” while keeping the same newest-first numbering.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-26 - Number creators newest-first
- What: Added a serial number to each Creator Information card. Serial numbers follow the existing newest-first creator API ordering, so the last saved creator appears at the top as S. No. 1; loaded additional pages continue the numbering.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed. No database or deployment changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Collapse secondary creator details
- What: Kept Phone, Email ID, Categories, Previously Worked, and Assigned Member visible on Creator Information cards. Moved city, language, performance metrics, and partnership totals into a collapsed accessible “More creator details” dropdown.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript syntax check and `git diff --check` passed. Focused frontend suite ran with 9 passing tests and 1 pre-existing date-field expectation failure; no automated live-DB tests or live changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Add creator deletion from Creator Follow-ups
- What: Added a Delete action to Creator Information cards and Partnership Dashboard > Creators List for any signed-in user. The action confirms the destructive operation in the browser, calls a protected `DELETE /api/influencers/:id` route, and removes the creator from the current dashboard state after success. Prepared an atomic Supabase RPC migration that deletes the creator and all follow-up history together.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/delete_influencer_with_followups.sql`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Backend and inline frontend JavaScript syntax checks passed, and `git diff --check` passed. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Move creator partnership dashboard into Creator Follow-ups
- What: Consolidated creator work into two top-level tabs on Creator Follow-ups: Creator Information for profiles and follow-up history, and founder-only Partnership Dashboard for creator totals, Accepted, Negotiate (Pending), and Creators List. Removed the Instagram Creators navigation item and rendered section from Founder Dashboard while preserving the existing API permission split and schema-availability behavior.
- Files: `frontend/influencer-followup.html`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Affected inline JavaScript compiled successfully and `git diff --check` passed. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Simplify creator profile cards
- What: Renamed the creator assignment label to Assigned Member, made each creator name open their Instagram profile in a new tab, placed the follower count directly below the name, and removed the redundant username and raw profile-URL rows from the card.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript compilation and `git diff --check` passed. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Restore localhost Supabase connectivity
- What: Diagnosed localhost login failures as outbound `EACCES` errors from a Node process started inside the restricted network sandbox. Restarted the service with normal network access; no authentication or creator code change was required.
- Files: `docs/WORKLOG.md`
- Verification: Local `/login.html` returned 200, and a read-only service-role lookup of the signing-in employee returned HTTP 200 with the account active and Instagram Creator Access enabled. No database changes were made.
- Commit(s): pending in working tree

## 2026-10-26 - Show creator assignee names
- What: Enriched creator API responses with the assigned employee's name and replaced the raw assigned-team-member UUID in creator details with that name. Creator profile editing also uses the resolved name when preserving a current assignment.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend syntax check, inline JavaScript compilation, and `git diff --check` passed. Restarted the local service on port 5000 and confirmed `/login.html` returns 200. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Use date-only creator follow-ups
- What: Renamed creator follow-up timing fields to Approach Date and Follow-up Date and changed both Add Creator and Add Follow-up controls to date-only inputs. Dates continue to use the existing Supabase timestamp columns and are saved at midnight IST.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Inline JavaScript compilation and `git diff --check` passed. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Add creator profile editing from Founder Dashboard
- What: Added an Instagram Creator Access-gated Edit action to Founder Dashboard's Creators List. The action opens the existing creator page in Edit Creator mode, pre-fills the saved profile, and updates only profile fields through new authenticated read/update routes; partnership totals keep their dedicated update flow and follow-up history remains append-only.
- Files: `frontend/founder-dashboard.html`, `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Backend syntax checks, inline JavaScript compilation, and `git diff --check` passed. Restarted the local service on port 5000; `/login.html` returned 200 and the new creator-profile route returned the expected 401 without a session. No automated tests or live database changes were run.
- Commit(s): pending in working tree

## 2026-10-26 - Prepare Instagram Creator dashboard totals
- What: Replaced the Instagram Creators hero metadata with cards for creator count, actual amount spent, and ads currently running. Added actual spend/ad-count fields for new creators once the schema is ready, an Update totals dialog for existing creators, a permission-gated metrics update API, and a founder-only aggregate API. A read-only availability check keeps the existing creator save form compatible with the current schema. Prepared additive Supabase SQL; the user chose to keep it local, so the new totals cannot load from the hosted project yet.
- Files: `frontend/founder-dashboard.html`, `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_metrics.sql.tmp` (local, git-ignored), `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed for edited application files. Restarted the local Node service on port 5000; `GET /login.html` returned HTTP 200. No automated tests or live database queries were run.
- Commit(s): none

## 2026-10-24 - Repair local app's creator storage contract
- What: With explicit user authorization, applied a guarded transaction to the Supabase project configured by the local app. Both legacy creator tables were empty. The repair kept and expanded `influencers`, replaced the unused `influencer_discussions` table/functions with `influencer_followups` and the three RPCs expected by the app, and granted the backend service role the required access. The one-off repair SQL is in an ignored `.tmp` file under `backend/sql/` per the project's migration policy.
- Files: `backend/sql/repair_influencer_storage.sql.tmp` (local, git-ignored), `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Transaction committed. Service-role REST reads of both tables and both listing RPCs returned HTTP 200. The REST schema lists `create_influencer_with_followup`, `list_influencers_page`, and `list_influencer_followups_page`. No synthetic creator was inserted; the user can retry their existing form.
- Commit(s): none

## 2026-10-24 - Diagnose creator storage schema mismatch
- What: The configured Supabase project has `influencers` and `influencer_discussions` from an older append-only discussion design. The current app expects `influencers` and `influencer_followups`, plus `create_influencer_with_followup` and `list_influencer_followups_page`; those objects are absent. The existing `influencers` table also denies `service_role` SELECT. The generic creator-storage message is triggered by missing RPC/table codes and does not mean there are zero tables.
- Files: `docs/WORKLOG.md`, `PROJECT_BRAIN.md`
- Verification: Read-only REST/OpenAPI checks against the local app's configured project found `influencer_followups` as `PGRST205`, `list_influencer_followups_page` as `PGRST202`, and `influencers` SELECT as `42501`; the existing `list_influencers_page` RPC reported zero saved profiles. No schema, data, or deployment change was made.
- Commit(s): none

## 2026-10-24 - Diagnose missing Add Creator action on localhost
- What: Found that localhost port 5000 was an older Node process while the updated app was on port 5051. Restarted the updated app on port 5000. An initial read-only check of the Supabase project configured in the local `.env` returned Postgres `42703` for the missing `employee_users.instagram_creator_access` column. The user then ran the ALTER manually; a second read-only check confirmed the column exists, with zero employees enabled at that point. After the user explicitly authorized it, enabled only their employee record's Instagram Creator Access flag in hosted Supabase.
- Files: `docs/WORKLOG.md`, `PROJECT_BRAIN.md`
- Verification: Port 5000 serves the updated frontend and `login.html` returns HTTP 200. Port 5051 is no longer listening. Read-only REST query returned HTTP 200 after the user's SQL and initially `Content-Range: */0` for enabled accounts. The authorized one-row REST update returned `instagram_creator_access: true`, and a separate read-only query confirmed it persisted. The agent applied no SQL.
- Commit(s): none

## 2026-10-24 - Restrict Instagram creator saves by employee access
- What: Added an explicit Instagram Creator Access boolean to employee creation and editing, enforced it on both creator save APIs, and made the creator page read-only for staff without access. Creator-only staff now land on the creator page after login. The new `employee_users.instagram_creator_access` column must be added manually in Supabase before deployment; no live SQL was applied.
- Files: `backend/services/authCore.js`, `backend/server.js`, `backend/test/influencerApi.test.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerWorkflow.test.js`, `frontend/users.html`, `frontend/influencer-followup.html`, `frontend/js/premium-ux.js`, shared script stamps in `frontend/*.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused creator API and UI checks passed (15 tests, 0 failures), including read-only staff and ADMIN write denial; `git diff --check` passed. No live database or deployment changes.
- Commit(s): none

## 2026-10-23 - Show creator follow-ups in Founder Dashboard
- What: Added an Instagram Creators section to Founder Dashboard. Founders can expand a saved creator to see the latest quote, pending/completed status, next follow-up date, derived reference number, and Instagram profile link; the view uses the existing authenticated APIs and adds no database objects.
- Files: `frontend/founder-dashboard.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: `git diff --check`; no automated tests run. Existing Supabase schema and live data were not changed.
- Commit(s): none

## 2026-10-22 - Wire creator saving and follow-up history
- What: Added authenticated creator/follow-up list and save APIs, server-side input validation, an atomic profile-with-first-follow-up SQL RPC and two paginated read RPCs (still exactly two tables). The creator page now saves, reloads saved cards, and adds/views later follow-ups; failed saves retain the form and show an error. Pending follow-ups have a red shade and completed follow-ups a green shade. Exact counts and prices remain strings across JSON boundaries, including the draft preview.
- Files: `backend/services/influencerCore.js`, `backend/server.js`, `backend/sql/create_influencer_tables.sql`, `backend/test/influencerCore.test.js`, `backend/test/influencerApi.test.js`, `backend/test/influencerTables.test.js`, `backend/test/influencerWorkflow.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused service, jsdom, HTTP and isolated PGlite tests exercise validation, authenticated saving, listing, multiple follow-ups, transaction rollback, exact large counts/prices, error handling and browser-role denial. Subsequent review added explicit same-site write-origin checks (including public HTTPS when NODE_ENV is unset), active-assignee validation, IST input conversion and padded-handle uniqueness tests. Visual browser preview uses stubbed data. No SQL was applied to live Supabase by the agent; schema application remains a manual rollout step and current live schema state has not been verified.
- Commit(s): none

## 2026-10-22 - Build frontend-only Add Creator page
- What: Added the protected Instagram creator page with an Add Creator dialog for the agreed profile, performance and optional first follow-up fields, plus an in-memory draft preview. Staff assignment reads the existing directory; the page explicitly does not save data or create tables in Supabase. Protected the new route and encoded/case aliases before static serving.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/test/influencerFrontend.test.js`, `backend/test/sessionGuard.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused jsdom/HTTP route tests and session-guard tests passed (9 tests, 0 failures); alias URLs redirected unauthenticated clients to login, draft preview escaped user input and made no write requests. `git diff --check` passed. No database or live-system changes.
- Commit(s): none

## 2026-10-22 - Prepare two-table influencer schema
- What: Added a one-time SQL script for `influencers` (profile/contact/performance) and `influencer_followups` (discussion, quoted price, contact and next-follow-up history), without a separate quotation table or ID. Kept direct browser roles unprivileged and service-role access limited to select/insert/update. No application route or page is wired to these tables yet.
- Files: `backend/sql/create_influencer_tables.sql`, `backend/test/influencerTables.test.js`, `docs/WORKLOG.md`
- Verification: Focused test failed before SQL existed, then passed on isolated PGlite (1 test, 0 failures) including stored profile details, two quotation-history rows, uniqueness, non-negative constraints, foreign key and authenticated-role read denial. SQL has not been applied in Supabase; no live data changed.
- Commit(s): none

## 2026-10-22 - Add shared Instagram navigation tab
- What: Moved the Instagram Influencer Follow-up launcher out of the Founder Dashboard's account controls and into the shared primary navigation, immediately after Report. The icon is now visible on every protected workspace page and uses the standard navigation-tab dimensions and behavior.
- Files: `frontend/css/workspace-theme.css`, `frontend/index.html`, `frontend/work.html`, `frontend/ops-workspace.html`, `frontend/cod-confirmation.html`, `frontend/abc-workspace.html`, `frontend/cs-workspace.html`, `frontend/report.html`, `frontend/founder-dashboard.html`, `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Safe Founder UI harness passed; static consistency check confirmed exactly one icon tab immediately after Report on all nine protected pages; browser preview confirmed the tab is 38x34 px; `git diff --check` passed. The destination page is not implemented in this repository.
- Commit(s): none

## 2026-10-21 - Replay every 2026 Founder Orders month for performance comparison
- What: Queried each 2026 Founder Orders month once using the read-only production RPC, then replayed each response through the committed and current local pages. January–October contained 4,380–10,454 orders per month; November–December had no orders. The redesigned charts used 214–225 SVG nodes in populated months versus 865–940 previously and were generally faster in local jsdom rendering.
- Files: `docs/WORKLOG.md`; temporary benchmark script removed after use
- Verification: Three page initializations and ten measured warm dashboard renders per version/month, with the same response supplied to both versions. Database queries and frontend timings were kept separate; no live data was changed. Results are local DOM timing, not browser paint or end-to-end user latency.
- Commit(s): none

## 2026-10-21 - Benchmark Founder Dashboard against production report data
- What: Compared the committed and current Founder Dashboard pages using the same read-only September 2026 production Orders RPC response (30 days, 8,646 orders). In local jsdom replay, median initial page-to-Orders-ready time was 170 ms versus 132 ms, median full Orders render was 78.1 ms versus 75.5 ms, and the five trend charts generated 920 versus 225 SVG nodes; this excludes browser paint and network latency.
- Files: `docs/WORKLOG.md`; temporary benchmark script removed after use
- Verification: One read-only production RPC response per benchmark run, with five page initializations and 20 measured warm renders per version. No live data was changed.
- Commit(s): none

## 2026-10-21 - Redesign Founder Dashboard charts
- What: Reworked Orders charts with clear primary trends, area fills, period summaries, crosshair exploration, and hover/tap/keyboard cards showing counts, cohort shares, and period comparison. Redesigned Products category mix as a donut with a count/share list and focused category details; improved narrow-screen chart layout.
- Files: `frontend/founder-dashboard.html`, `backend/scripts/test-founder-ui.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Safe Founder UI harness passed with daily/monthly chart interaction and category hover checks; `git diff --check` passed. Inspected synthetic desktop Orders and Products previews in headless Edge; no live data or SQL changed.
- Commit(s): none

## 2026-10-21 - Cache completed Founder Dashboard ranges in the page
- What: Added bounded in-memory caches for completed-month Orders, Products, and Customers ranges so revisits in the same tab render immediately. Refresh bypasses and replaces both the page cache and the founder server cache; saving order targets clears the page's historical Orders cache.
- Files: `frontend/founder-dashboard.html`, `backend/server.js`, `backend/scripts/test-founder-ui.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Safe Founder UI harness passed for historical revisits and Refresh; `node --check server.js` and `git diff --check` passed. No live database scripts were run.
- Commit(s): none

## 2026-10-21 - Restore local login database access
- What: Diagnosed local login HTTP 500 as the app process lacking network access to the configured Supabase project. Restarted the local service with network access; no application code or live data changed.
- Files: `docs/WORKLOG.md`
- Verification: A read-only `employee_users` query succeeded with network access. A dummy login changed from HTTP 500 to the expected HTTP 401, and `/login.html` returned HTTP 200 on the restarted process.
- Commit(s): none

## 2026-10-21 - Clear npm dependency audit
- What: Updated the locked transitive `follow-redirects` dependency from 1.16.0 to 1.16.1 to resolve the remaining high-severity redirect-header advisories.
- Files: `backend/package-lock.json`, `docs/WORKLOG.md`
- Verification: `npm.cmd audit fix` reported zero vulnerabilities; `npm.cmd audit --omit=dev --json` reported zero production vulnerabilities; `npm.cmd ls follow-redirects axios` confirmed Axios resolves 1.16.1.
- Commit(s): none

## 2026-10-15 - Increase Rimi productivity adjustment to 30 minutes
- What: Changed the qualifying Rimi Banerjee agent-login-details upload adjustment from 10 minutes to 30 minutes (1,800 seconds). The adjustment remains limited to the existing qualifying productivity-row workflow.
- Files: `backend/scripts/sync.js`, `docs/WORKLOG.md`
- Verification: Source inspection confirmed the constant and success/error messages use the 30-minute/1,800-second adjustment. No live row was modified.
- Commit(s): none

## 2026-10-15 - Expand Founder cancellation buckets
- What: Added canonical Shopify cancellation-tag normalization for seven mutually exclusive Founder Orders buckets: `Customer_Cancelled`, `COD_CANCELLED`, `CX_NC`, `Prod/color_changeby_cx`, `Offer_Not_Applied`, `C2P_Cancelled`, and `Pincode_Nonfunctional`. `C2P_Cancelled` accepts both `C2P_Cancelled` and `C2P-ORDER-CANCELLED`; other unrecognized cancellation-like tags fall back to `Customer_Cancelled`. Exposed all seven buckets for Overall, COD, Prepaid, and Partially Paid dashboard cards while preserving RTO exclusion and existing cohort/net-order rules.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_orders.sql`, `frontend/founder-dashboard.html`, `backend/test/founderCancellationBreakdown.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Static SQL/source assertions and focused test updates completed; live Supabase SQL was not applied and no live data was changed. Runtime test execution was attempted but the shell helper repeatedly failed before process launch.
- Commit(s): none

## 2026-10-14 - Update login-detail import handling
- What: Updated the Ozontel Agent Login Details upload flow to apply a targeted adjustment directly to one qualifying source row; uploads without a qualifying row add nothing.
- Files: `backend/scripts/sync.js`, `backend/sql/get_team_performance_dashboard.sql`, `PROJECT_BRAIN.md`
- Verification: `node --check backend/scripts/sync.js`; repository SQL/source inspection. No live SQL or data mutation was performed.
- Commit(s): `4d28320` Update login-detail import handling

## 2026-10-13 - Restore prior ABC conversion assignments
- What: Corrected the rollout cleanup behavior by restoring 36 previously assigned ABC leads that had a first-30-hour Shopify match and a recorded `SAVE_OUTCOME`. Ownership was recovered from the latest recorded ABC work actor; 25 matched cleanup rows had no recorded work actor and remain unassigned rather than receiving invented ownership.
- Files: `docs/WORKLOG.md`
- Verification: Live audit confirmed 36 restored assigned conversion leads and 25 unmatched-to-an-agent rows left unassigned.
- Commit(s): none

## 2026-10-13 - Cache ABC retention matches
- What: Added and backfilled `abc_retention_matches` for the ABC 30-hour Shopify contact rule, with triggers for new/updated ABC leads and Shopify orders. Updated the ABC listing RPC to use the indexed cache instead of rescanning Shopify on every request.
- Files: `backend/sql/abc_retention_match_cache.sql`, `backend/sql/get_abc_workspace_orders_paginated.sql`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Live cache contains 8,170 matches; both maintenance triggers are installed; the ABC RPC returned a page and total count in about 6 seconds versus 30–36 seconds before the cache.
- Commit(s): none

## 2026-10-13 - Guard ABC listing against statement timeout
- What: Reworked the ABC retention eligibility calculation to use a set-based contact match and materialized eligible leads once per request. Added a scoped 60-second statement timeout to the ABC listing RPC after the live 30-hour rule query exceeded the default database limit.
- Files: `backend/sql/get_abc_workspace_orders_paginated.sql`, `docs/WORKLOG.md`
- Verification: Live RPC definition confirmed the 30-hour rule, `statement_timeout=60s`, and successful page response with a total count. Query still takes roughly 36 seconds and should receive a deeper performance follow-up.
- Commit(s): none

## 2026-10-13 - Apply ABC 30-hour retention rule
- What: Applied the ABC retention-window indexes and listing, assignment, and save RPC definitions to the configured production Supabase project. Unassigned and hidden 96 currently assigned leads that were ineligible under the rule: 36 younger than 30 hours and 60 with a matching Shopify order during the first 30 hours.
- Files: `docs/WORKLOG.md`
- Verification: Live RPC definitions confirmed the 30-hour condition; post-cleanup read-only audit found zero assigned ineligible ABC leads. Supabase performance advisors returned existing informational findings plus the newly unused retention indexes.
- Commit(s): none

## 2026-10-13 - Add Delivered % gate to new incentive rules
- What: Added a shared eligibility gate to the new incentive structure: monthly Delivered % must be strictly above 89% for both OPS + NDR/RTO and CS + COD incentives. The document now states that 89% or below produces no incentive and updates the OPS example accordingly; the CS + COD gate applies to both the confirmation pool and C2P payout.
- Files: `incentive-structure-print.html`, `docs/WORKLOG.md`
- Verification: HTML tag-balance check passed; `git diff --check` passed; targeted text checks confirmed both team sections contain the gate and below-threshold outcome.
- Commit(s): none

## 2026-10-13 - Clarify April-June incentive print statement
- What: Reworked the Dispatch OPS section so each month is shown once with the eligible roster, pickup result, applicable tier, payout per person, and total team payout. Removed contradictory hidden legacy rows, clarified that team payout is the per-person amount multiplied by three, corrected the stale summary total, and aligned the hidden chart data with the revised payouts.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: HTML tag-balance check passed; `git diff --check` passed; arithmetic check confirmed the payable summary totals ₹91,448.55. Browser visual inspection was blocked because the connected Chrome profile was locked by a running browser.
- Commit(s): none

## 2026-10-08 - Generate local Graphify codebase graph
- What: Installed the official `graphifyy` CLI with its optional SQL parser and generated a local code-only graph/report for the repository. The graph includes application code and Supabase SQL/RPC structure; no live database introspection or deployment action was performed.
- Files: `graphify-out/` (ignored local artifacts), `.gitignore`, `docs/WORKLOG.md`
- Verification: Graphify extraction completed with 1,364 nodes, 2,356 edges, and 101 communities; `graphify query` and `graphify explain 'backend/server.js'` returned results.
- Commit(s): none

## 2026-10-07 - Resync Shopify orders for Q1 2025
- What: Re-ran the Shopify historical sync for 2025-01-01 through 2025-03-31 using the `created_at` query field after the initial stored counts appeared implausibly low. The normal path upserted Shopify rows and refreshed master orders, journey logs, and report facts.
- Files: `docs/WORKLOG.md`
- Verification: Live sync completed with 1,206 Shopify API order records and 1,395 source rows; 610 unique order IDs were scoped for master/report refresh, 482 master records changed, and report-fact refresh completed without failure. Postflight month counts: January 44 Shopify unique / 43 report facts / 44 master orders; February 134 / 134 / 134; March 418 / 419 / 418. Differences are limited to date-basis reconciliation between Shopify creation timestamps and IST report dates.
- Commit(s): uncommitted local changes

## 2026-10-07 - Backfill Shopify orders created in 2024
- What: Added an allowlisted `created_at` query-field option to the Shopify custom order backfill so historical creation windows do not depend on orders being updated during the same period. Ran the bounded 2024 backfill and refreshed affected master orders, journey logs, and report facts through the existing idempotent sync path.
- Files: `backend/shopify/shared/syncConfig.js`, `backend/shopify/orders/orderSync.js`, `backend/test/shopifyOrders.test.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --test test/shopifyOrders.test.js` (5 passing); live backfill completed with 1,184 API order records observed, 592 unique order IDs, 1,450 source rows processed, 588 changed master orders, and report facts refreshed for 592 orders; postflight read-only counts found 725 persisted 2024 Shopify rows, 592 report-fact rows, and 591 master-order rows. No push/deploy performed.
- Commit(s): uncommitted local changes

## 2026-10-06 - Add grouped views to Founder Products sales table
- What: Added an accessible SKU-wise and Productwise selector beside the sales table heading. Productwise removes the recognized color suffix and aggregates by product SKU family and size. Quantities sum across source rows and allocations continue to use total delivered units.
- Files: `frontend/founder-dashboard.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Source review confirmed the component-name catalog's color suffixes and the `GLS-FG-303` → `GLS-FG` / `tiffins_580_green` → `tiffins_580` transformation; `git diff --check`. No application tests run.
- Commit(s): pending

## 2026-10-06 - Make 550 ml and 750 ml bottle component names explicit
- What: Renamed all 750 ml bottle mapping rows to size-and-color-specific component names, enforced the canonical names for all six 550/750 ml component SKUs, and synchronized the 27 saved monthly SKU labels without changing quantities or category totals.
- Files: `backend/sql/product_map_bottle_component_names.sql`, `docs/PRODUCT_MAPPING.md`, `docs/WORKLOG.md`
- Verification: Pre-change live audit found 25 grey, 25 blue, and 24 green 750 ml mapping rows with unsized names; the nine saved month caches contained 27 old labels. Post-change read-only audit found all 78 750 ml rows and six 550 ml rows correctly named/category `bottles`, zero mapping mismatches, zero stale cached labels, 27 updated cached labels, and the check constraint active. No application tests run; no app code changed.
- Commit(s): pending

## 2026-10-06 - Canonicalize glass bottle product-map categories
- What: Normalized every 550 ml glass bottle component row to category `bottles`, added a database constraint preventing the legacy `glass_bottles` category from returning, and documented the product-map category invariant. Kept the Founder Products read-side alias as compatibility protection. Existing monthly category-cache rows already contain one `bottles` row and no split category.
- Files: `backend/sql/product_map_bottle_category_invariant.sql`, `backend/sql/founder_dashboard_products.sql`, `docs/PRODUCT_MAPPING.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Pre-change audit found only the three 550 ml color component names under `glass_bottles` (two map rows each); 750 ml mappings already used `bottles`. After applying the migration, read-only verification found all six 550 ml rows under `bottles`, zero `glass_bottles` rows, and the check constraint active. Saved Founder Products monthly caches already contained only `bottles`, so no cache refresh was needed.
- Commit(s): pending

## 2026-10-06 - Normalize three-unit combo names to dashboard product families
- What: Updated the three-unit combo CSV to group color variants under the dashboard product-map family/size labels (for example, `Glass Bottle`, `Glass Bottle 550`, and `Tiffin 580`). All 1,080 normalized combo signatures remain included. Sticker and personalization line items are omitted from combo labels like unmapped dashboard add-ons, while the orders remain in monthly totals; bundle SKUs may expand to multiple mapped component labels.
- Files: `artifacts/three_unit_sku_combos_3pcs_monthwise_2026_jan_sep.csv`, `docs/WORKLOG.md`
- Verification: Artifact-tool CSV import and saved-file re-import; all nine monthly counts still reconcile to the report facts exactly-three Shopify quantity counts (59,481 Jan-Sep total).
- Commit(s): pending

## 2026-10-06 - Break out exactly-three-unit orders by monthly product combo
- What: Created a complete Jan-Sep monthwise combo export for orders whose Shopify line-item quantity total is exactly 3. Combos list product names/SKUs with their ordered quantities; all 6,526 distinct combo signatures are included so no Top500 truncation affects monthly totals.
- Files: `artifacts/three_unit_sku_combos_3pcs_monthwise_2026_jan_sep.csv`, `docs/WORKLOG.md`
- Verification: Read-only Supabase query; monthly combo totals reconcile to 2,102, 5,154, 8,109, 6,540, 7,844, 8,782, 6,934, 7,422, and 6,594 (59,481 total). Artifact-tool CSV import and saved-file re-import confirmed 6,526 rows and 12 columns.
- Commit(s): pending

## 2026-10-06 - Reconcile report-order piece-count distribution
- What: Audited Jan-Sep 2026 all-report-order counts by Shopify `report_order_facts.shopify_lineitem_qty_total` (1, 2, 3, 4, and 5+ ordered units), with eight orders lacking a parsed quantity kept in an Unknown bucket. Monthly buckets reconcile to all 75,147 report orders. This is ordered Shopify line-item quantity and is a different measure from distinct mapped-component combo counts; do not use it as a direct validation of exact-three combo CSV counts.
- Files: `docs/WORKLOG.md`
- Verification: Read-only Supabase aggregation; each monthly bucket total equals the corresponding all-report-order total, and Jan-Sep buckets sum to 75,147.
- Commit(s): pending

## 2026-10-06 - Break out all-orders exact-three combos by month
- What: Exported every Jan-Sep combo signature for report orders with exactly three distinct mapped component SKUs, including all report statuses. Retained the Top500 CSV column layout and ranked by all-status Jan-Sep count; included all 874 signatures so monthly totals reconcile fully.
- Files: `artifacts/all_orders_exactly_3_component_combos_monthwise_2026_jan_sep.csv`, `docs/WORKLOG.md`
- Verification: Read-only Supabase query; all nine month sums match the supplied all-orders exact-three totals. Artifact-tool CSV import confirmed 874 rows and 12 columns. No application tests run.
- Commit(s): pending

## 2026-10-06 - Export exact three-component monthly order counts
- What: Added monthly January-September counts for report orders with exactly three distinct mapped component SKUs, split into all report statuses and delivered-only. Preserved the Top500 Shopify exclusions and IST month bounds.
- Files: `artifacts/exactly_3_mapped_component_orders_2026_jan_sep.csv`, `docs/WORKLOG.md`
- Verification: Read-only Supabase query; validated CSV structure and month rows with the spreadsheet artifact tool. No application tests run.
- Commit(s): pending

## 2026-10-06 - Cache Founder Products by month
- What: Added durable monthly SKU/category summaries so multi-month Founder Products ranges combine saved month totals. The current month remains live, completed summaries expire after one day, and the dashboard Refresh action forces selected months to recompute. Applied the RPC/table changes and function search-path hardening to the configured GLASAFE OPS Supabase project; warmed Jan-Jun 2026 summaries.
- Files: `backend/sql/founder_dashboard_products.sql`, `backend/server.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Supabase RPC returned Jan-Jun 2026 totals (105,275 units, 58 SKUs, 6 categories); confirmed six monthly cache rows exist. `node --check backend/server.js`; `git diff --check` on changed implementation/docs. Security/performance advisors showed pre-existing project findings; the new uncached function's mutable search path was fixed.
- Commit(s): pending

## 2026-10-06 - Correct monthly Top500 combo export
- What: Replaced the mistaken bundle-unit export with a monthwise version of `top500_combos.csv`. Each monthly count is distinct delivered orders containing the mapped three-component combo, assigned by `report_order_facts.order_date_ist`; the nine monthly counts reconcile to all 500 saved Jan-Sep totals. The earlier bundle-unit artifact remains locked by another process and could not be removed or overwritten; use the corrected monthwise file.
- Files: `artifacts/top500_combos_monthwise_2026_jan_sep.csv`, `artifacts/three_product_combo_sales_2026_jan_sep.csv` (locked, stale), `top500_combos.csv`, `docs/WORKLOG.md`
- Verification: Read-only query against the repository's configured Supabase project; compared all 500 monthly sums to the saved Top500 `order_count` values (500/500 exact) and validated the exported CSV. No application tests run.
- Commit(s): pending

## 2026-10-06 - Document timezone and report date flow
- What: Added a focused map of how IST date picker values flow through APIs and reporting RPCs, the verified timestamp/date column conventions, conversion formulas, affected reporting SQL, and safe rules for future filters and writes. Linked it from the project brain and guide.
- Files: `docs/TIMEZONES_AND_DATE_RANGES.md`, `PROJECT_BRAIN.md`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: Cross-checked the column inventory and RPC list against the October 6 live Supabase audit and the applied SQL cleanup; `git diff --check`. No application tests run.
- Commit(s): pending

## 2026-10-06 - Diagnose ABC workspace statement timeout
- What: Confirmed the ABC workspace RPC and both caller signatures were already installed in Supabase; the generic backend error was incorrectly appending the “run SQL” hint to all RPC errors. Traced the timeout risk to PostgREST's 8-second role timeout and heavy temporary-file I/O from the RPC; applied a scoped 8 MB `work_mem` setting to the core ABC query and changed the backend hint to appear only for missing-function/schema-cache errors.
- Files: `backend/sql/get_abc_workspace_orders_paginated.sql`, `backend/server.js`, `docs/WORKLOG.md`
- Verification: Verified both live RPC signatures and the scoped `work_mem=8MB` function setting; `node --check backend/server.js`, `git diff --check`. No app tests run. Post-change execution performance still needs observation under workspace traffic; no full `EXPLAIN ANALYZE` load was run.
- Commit(s): pending

## 2026-10-06 - Normalize Founder Products bottle category
- What: Mapped `glass_bottles` into the `bottles` category in Founder Products output, keeping the product map's component labels unchanged. Confirmed the blank-SKU fallback feeds the shared component sales set used by both SKU totals and category totals.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: Applied the function update to live Supabase and queried September 2026: category count is six, one `bottles` row returned (3,093 units), and 550 ml SKU units remain 112 grey, 97 green, and 94 blue (303 total). `git diff --check`; no app tests run.
- Commit(s): pending

## 2026-10-01 - Fix Kwikengage agent-report sync-status table mismatch
- What: The upload portal's "last synced" status for KWIKENGAGE_AGENT_REPORT read `agent_report_imported_at` from the `kwikengage` table, but the Sep 15 2026 KwikEngage assignment migration moved agent-report writes to `kwikengage_agent_assignments` without updating this lookup, so the status never reflected real uploads even though ingestion itself was unaffected.
- Files: `backend/services/syncService.js`
- Verification: `npm test` (82 tests, all passing).
- Commit(s): pending

## 2026-09-29 - Add substantial-task brain review
- What: Made a bounded post-task review of verified project knowledge, unresolved intent, focused docs, routing, roster fit, and reliability gaps part of substantial-task completion. Corrected `.gitignore` exceptions so Claude agent definitions beneath the ignored `.claude/` directory are trackable.
- Files: `AGENTS.md`, `.agents/agents/project_brain.toml`, `.claude/agents/project-brain.md`, `.gitignore`, `docs/WORKLOG.md`
- Verification: Confirmed Claude agent files are no longer ignored; `git diff --check`. No application tests run (agent workflow/docs only).
- Commit(s): pending

## 2026-09-29 - Establish project brain and agent workflow
- What: Reused the existing architecture guide and worklog, added a concise project brain, expanded agent routing/invariants, and added aligned Codex and Claude Code architect, brain, and Supabase schema/RPC role definitions. The database specialist is justified by recurring manually deployed SQL/RPC work with live compatibility risk.
- Files: `AGENTS.md`, `PROJECT_BRAIN.md`, `.agents/agents/`, `.claude/agents/`, `.gitignore`, `docs/WORKLOG.md`
- Verification: Reviewed project instructions, deployment/database hazards, architecture docs, README, and backend manifest; checked native definition locations/content and `git diff --check`. No application tests run (documentation and agent workflow only).
- Commit(s): pending

Append-only, newest entry first. Per `CLAUDE.md`'s Worklog protocol: after each completed task, add an entry in this exact shape.

```markdown
## YYYY-MM-DD - <short title>
- What: <one or two sentences>
- Files: <key paths>
- Verification: <tests/checks run>
- Commit(s): <hash> <subject>
```

## 2026-09-23 - Add read-only Uniware order sync
- What: Added Uniware OAuth/REST access, normalization and event-diff helpers, incremental/single-order/bounded-backfill sync, run tracking, protected Express triggers, manually applied Supabase schemas, cron reference SQL, and operator documentation. Updated OAuth to the documented GET/query contract, aligned response mapping/pagination after reviewing live responses, and removed an unsupported top-level `pageSize` from the incremental search request. Temporary live-check scripts were removed after confirming OAuth and order reads.
- Files: `backend/uniware/`, `backend/scripts/fetch-uniware-orders.js`, `backend/scripts/uniware-backfill.js`, `backend/sql/create_uniware_*.sql`, `backend/sql/uniware_sync_cron.sql`, `backend/server.js`, `backend/.env.example`, `CLAUDE.md`, `docs/UNIWARE_SYNC.md`
- Verification: `node --check` on Uniware/scripts/server JavaScript; `npm.cmd test` (82 passed); `git diff --check`; OAuth and direct order read succeeded; Supabase sync not run.
- Commit(s): (pending commit in this working tree)

## 2026-09-15 - Preserve sessions on page refresh and remove upload cache
- What: Removed the refresh-to-login behavior from the compatibility session guard and updated its regression tests. Deleted 191 ignored temporary CSV upload artifacts from `backend/csv/uploads` (~314 MB); reusable source, schema, test, and application files were retained.
- Files: `frontend/js/session-guard.js`, `frontend/*.html`, `backend/test/sessionGuard.test.js`, `backend/csv/uploads/`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend/`; `git diff --check`.
- Commit(s): not committed

## 2026-09-15 - Keep chat open while selecting linked orders
- What: Prevented order suggestion and linked-order chip clicks from reaching the panel outside-click closer, so selecting or removing an order link no longer closes the chat window.
- Files: `frontend/js/chat.js`, `docs/WORKLOG.md`
- Verification: `node --check frontend/js/chat.js`; `node scripts/test-chat-notify.js` from `backend/` (127 passed, 0 failed); `git diff --check`.
- Commit(s): not committed

## 2026-09-15 - Add order-linked task workflow and completion review
- What: Reused `chat_messages` and `chat_completed_tasks` to add optional order links, order-prefix search, Self/Assigned-to-me/Others task views, completion notes, and assigner acknowledgement for delegated work. Added the migration RPCs/indexes without introducing a task table.
- Files: `backend/services/chatCore.js`, `backend/services/socket.js`, `backend/server.js`, `backend/sql/add_chat_task_metadata.sql`, `frontend/js/chat.js`, `frontend/css/chat.css`, `frontend/*.html`, `CLAUDE.md`
- Verification: `node --check` for changed JS; `npm.cmd test` from `backend/` (77 passed); `git diff --check`.
- Commit(s): not committed

## 2026-09-15 - Fix stale chat thread rendering during navigation
- What: Chat now clears the previous thread immediately, shows a loading state, and discards late responses from older conversation requests. Older-message pagination also captures its conversation/cursor before fetching so a quick thread switch cannot render results into the wrong chat.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`, `docs/WORKLOG.md`
- Verification: `node --check frontend/js/chat.js`; `node scripts/test-chat-notify.js` from `backend/` (127 passed, 0 failed); `git diff --check`.
- Commit(s): not committed

## 2026-09-15 - Refine chat panel visual design and resizing
- What: Reworked the chat panel into a compact 420x600 surface with calmer typography, spacing, rounded surfaces, lighter borders, a single-line growing composer, and a more restrained hierarchy for conversations, messages, tasks, and controls. Removed the left and bottom resize edges; the bottom-left corner grip now resizes both dimensions and is hidden on mobile, where chat remains full-screen.
- Files: `frontend/css/chat.css`, `frontend/js/chat.js`, `frontend/*.html`, `backend/scripts/test-chat-notify.js`
- Verification: `node --check frontend/js/chat.js`; `npm.cmd test` from `backend/` (77 passed); `node scripts/test-chat-notify.js` from `backend/` (127 passed, 0 failed); `git diff --check`.
- Commit(s): not committed

## 2026-09-15 - Implement chat security, performance, storage, and UX fixes
- What: Hardened conversation/member authorization, task conversation checks, private signed attachment URLs with orphan cleanup, atomic text-message/unread RPC paths, shared presence state, lazy Socket.IO loading, cached auth lookup, and local socket state updates that avoid redundant reloads. Tightened the responsive chat panel/composer, added input length guards, documented the new SQL/env setup, and updated the notification harness for assignee-only task-list refreshes.
- Files: `backend/server.js`, `backend/services/chatConversations.js`, `backend/services/chatCore.js`, `backend/services/socket.js`, `backend/sql/get_chat_unread_counts.sql`, `backend/sql/send_chat_message.sql`, `backend/sql/add_chat_message_attachments.sql`, `backend/.env.example`, `frontend/js/chat.js`, `frontend/js/premium-ux.js`, `frontend/css/chat.css`, `frontend/*.html`, `README.md`, `CLAUDE.md`, `backend/scripts/test-chat-notify.js`
- Verification: `npm.cmd test` from `backend/` (77 passed); `node backend/scripts/test-chat-notify.js` (129 passed, 0 failed); Node syntax checks for changed JS files. SQL changes are not live until manually run in Supabase.
- Commit(s): not committed

## 2026-09-15 - Audit chat architecture, performance, schema, and UX
- What: Completed a read-only end-to-end review of the shared chat widget, REST and Socket.IO flows, Supabase data layer/SQL, attachment storage, tests, and responsive/accessibility design. Confirmed high-priority authorization gaps on thread/member reads, N+1 unread queries and redundant client refreshes, a split presence-state bug, public attachment exposure, non-atomic conversation/message writes, legacy code/schema/indexes, and several UX/error-state weaknesses; no application code or production data was changed.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`, `frontend/*.html`, `backend/server.js`, `backend/services/chatCore.js`, `backend/services/chatConversations.js`, `backend/services/socket.js`, `backend/sql/*chat*.sql`, `backend/test/chatConversations.test.js`, `backend/scripts/test-chat-notify.js`, `README.md`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` (77 passed); `node scripts/test-chat-notify.js` (129 passed); read-only live Supabase schema/count/bucket and aggregate integrity checks (no message bodies printed). Dedicated browser rendering was unavailable in this session, so visual findings are source- and harness-based rather than a live screenshot review.
- Commit(s): not committed

## 2026-09-15 - Fix the 6 failing [RESIZE] checks in the chat harness
- What: Two `[RESIZE]` blocks in `test-chat-notify.js` opened the panel, stored a 384x540 baseline, then clicked `#chatToggle` once "to re-open" - but the toggle closes an open panel, so the baseline was never applied and the drag started from chat.js's hard-coded 768x1080 fallback (848px / 658px instead of 464px / 540px). It passed before only because that fallback used to be 384x540, until the panel defaults were doubled. The tests now click close then open. No app behaviour change; also corrected the stale "(384x540)" defaults comment in `chat.js`.
- Files: `backend/scripts/test-chat-notify.js`, `frontend/js/chat.js` (comment only)
- Verification: `node scripts/test-chat-notify.js`: 129 passed, 0 failed.
- Commit(s): not committed

## 2026-09-15 - Chat attach button moved outside the composer textarea
- What: The upload/attach button no longer sits absolutely inside the textarea's top-right corner; `#chatComposerWrap` is now a flex row with the textarea (`flex: 1; min-width: 0`) on the left and a fixed 44px round button on the right, so the textarea narrows cleanly as the panel is drag-resized (320-920px). Also pinned the button's `min-width`/`min-height` to 44px, overriding premium-ux.css's bare `button { min-width: 88px }` that had stretched it into a pill. Drop target, paste and click-to-browse behaviour unchanged (CSS only). `chat.css` cache-bust bumped to `?v=20260918` on all 9 pages.
- Files: `frontend/css/chat.css`, `frontend/*.html` (cache-bust stamp)
- Verification: headless Chrome render of the composer markup with the real `premium-ux.css` + `chat.css` (and work.html's `textarea` rules) at 320/560/920px panel widths - no overlap or overflow. `node scripts/test-chat-notify.js`: 123 passed, 6 failed - all 6 in `[RESIZE]` panel-size math, which does not load chat.css.
- Commit(s): not committed

## 2026-09-14 - Resizable chat panel (left edge, bottom edge, bottom-left corner)
- What: The floating chat panel can now be resized by dragging: the left edge widens it leftward (its right edge is anchored under the Chat button), the bottom edge grows it downward, and the bottom-left corner grip does both at once. Sizing moved from a fixed 384x540 to two CSS custom properties (`--chat-panel-w/h`) that only the resizer writes; a Pointer-Events drag clamps to 320x360 min / 920x980 max (further capped by the live viewport) and persists the size per browser in `glasafe-chat-panel-size` localStorage, re-applied and re-clamped on every panel open. Handles are hover-only strips inset inside the rounded corners so no content clicks are intercepted; no other feature, storage key, or page layout is touched.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260911 -> 20260914), `backend/scripts/test-chat-notify.js`
- Verification: `node --check` on chat.js and the harness; `node scripts/test-chat-notify.js` 129 passed (17 new: stored-size apply + viewport clamp, left/bottom/corner drag math and persistence, per-axis isolation, right-button no-op, min/max clamps, corrupt-storage tolerance); `npm test` 74 passed. Real-browser drag not exercised (jsdom has no layout or PointerEvent; drags simulated with MouseEvents carrying clientX/Y - handlers read only those fields).
- Follow-up (same task, user-reported with PICS/DRAG.png): the drag zone rendered as a wide grey slab instead of the border line. Root cause was the documented-in-worklog premium-ux.css `button { min-width: 88px; min-height: 40px }` floor, which clamps width/height no matter how specific - the 6px left strip used 88px and its hover tint painted the whole slab. Fixed in chat.css by resetting `min-width/min-height` to 0 on `.chat-resize-handle` (the same defence as `.chat-header-back`), plus `width: auto` (pages like index.html carry a bare `button { width: 100% }`) and a `.chat-resize-handle:hover` reset for the shared `button:hover` lift (translateY + shadow). Verified with a one-off jsdom computed-style check in the real cascade (premium-ux.css -> chat.css -> worst-case inline `button { width: 100%; padding: 13px }`): all three handles now report min 0 and 6/6/16px sizes; cache-bust bumped to `?v=20260915` on all 9 pages; harness 129 passed and `npm test` 74 passed re-run after the fix.
- Commit(s): pending (not committed)

## 2026-09-11 - CSV/Excel attachments and spreadsheet tasks
- What: Excel files (`.xlsx`, `.xls`) are now allowed chat attachments, and every allowed attachment - images, PDF, CSV, Excel - can be assigned as a 1:1 task. Caption-less spreadsheet tasks read "assigned you a spreadsheet" / "Spreadsheet task" / "📊 Spreadsheet" and render as the existing file card. Because Windows browsers often send CSV/Excel as `application/octet-stream`, `text/plain` or with no type, both sides now fall back to the file extension: `withKnownType()` in `chat.js` re-types the File before the checks/upload, and multer's `fileFilter` normalises `file.mimetype` via the new pure `chatAttachmentType()` so Storage gets the real type. The allowed-type list moved from `server.js` into `services/chatConversations.js` (`CHAT_ATTACHMENT_TYPES`); the task route no longer does its own type check (the upload filter already restricts). Picker/drop/paste now share `tryStageFile()`. Picker `accept` and the rejection toast/tooltip mention Excel.
- Files: `frontend/js/chat.js`, `backend/services/chatConversations.js`, `backend/server.js`, `backend/test/chatConversations.test.js`, `backend/scripts/test-chat-notify.js`
- Verification: `node --check` on chat.js, server.js, chatConversations.js; `npm test` 74 passed (3 new `chatAttachmentType` tests); `node scripts/test-chat-notify.js` 112 passed (15 new: untyped `.xlsx` and octet-stream `.csv` staged, assignable and posted with the real type, unchanged size; `.docx` rejected with the new toast; spreadsheet rendering and notification); a throwaway local Express+multer check confirmed a mimetype set in `fileFilter` survives to `req.file` (octet-stream `.xlsx` -> xlsx type, `text/plain` `.csv` -> `text/csv`, `.docx` rejected). Restarted the local server (PID 19656, 13:26), route answers 401. Not exercised with a logged-in upload.
- Commit(s): none
- Follow-up (same day): the user reported "still can't assign". Their tab had the new `chat.js` and a CSV task to Arjo Dey was in fact created (13:28:44 IST), so CSV worked; but the `GlasafeOPS` Storage bucket's "Allowed MIME types" list had no `.xlsx` type, so every `.xlsx` upload would be refused by Storage. With the user's go-ahead, added `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` via `storage.updateBucket` (read back: public unchanged, size limit unchanged, all 14 previous types kept, now 15). Documented the bucket-setting requirement in `add_chat_message_attachments.sql` and next to `CHAT_ATTACHMENT_TYPES`. Also noted for the user: the Tasks tab lists tasks assigned *to* you, so a task you assign only appears in the thread and in the assignee's Tasks tab.


## 2026-09-11 - Assign a PDF as a task
- What: PDFs can now be assigned as tasks from a 1:1 chat, like images: Assign Task stays visible for a staged PDF (still hidden for CSV), the file goes through the same `POST /api/chat/tasks/attachment` route (server check widened to `image/*` or `application/pdf`, kept in sync with the new `isTaskAttachment()` in `chat.js`), and the task shows the existing PDF file card in the thread and Tasks tab. Caption-less file tasks read "assigned you a PDF" / "PDF task" / "📄 PDF" (images keep "an image" / "Image task" / "📷 Image") via `taskFileLabel()`. PDFs are never shrunk. Task-bubble CSS indent now covers the file card too. No SQL change - the task archive already stores `attachment_path/name/type`.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`, `backend/server.js`, `backend/scripts/test-chat-notify.js`
- Verification: `node --check` on chat.js and server.js; `node scripts/test-chat-notify.js` 97 passed (10 new: PDF shows Assign Task, CSV doesn't; PDF task renders as a file card with "a PDF" heading and "PDF task" row; the PDF is posted unchanged to the task route with the peer as assignee; "📄 PDF" notification); `npm test` 71 passed. Restarted the local server (now PID 23900, started 13:13) and confirmed the route answers 401. Server-side PDF acceptance not exercised with a logged-in request.
- Commit(s): none


## 2026-09-11 - Paste an image into chat with Ctrl+V
- What: A `paste` listener on `#chatThread` (in `wireAttachmentInput()`, `frontend/js/chat.js`) stages a clipboard image exactly like a picked or dropped file - preview chip, caption, Send or Assign Task, the existing 10 MB/type checks, and shrink-before-upload at send time. Clipboard images are renamed from the generic `image.png` to `pasted-image-YYYYMMDD-HHMMSS.<ext>`. If the clipboard also carries plain text (Excel/Word copies include a picture of the cells), the normal text paste proceeds and nothing is staged. Attach-button tooltip mentions Ctrl+V. Frontend-only; no restart needed.
- Files: `frontend/js/chat.js`, `backend/scripts/test-chat-notify.js`
- Verification: `node --check frontend/js/chat.js`; `node scripts/test-chat-notify.js` 87 passed (13 new: screenshot paste staged + named + Assign Task shown + sent to the attachment route; text paste, Excel-style text+picture paste and a pasted PDF left alone; >10 MB pasted image rejected with the toast); `npm test` 71 passed. Not exercised with a real OS clipboard in Chrome (jsdom stub of Chrome's `clipboardData` shape).
- Commit(s): none


## 2026-09-11 - Image tasks: stale-server fix, shrink images before upload
- What: The user reported (`PICS/Task.png`) that Assign Task with a staged image did nothing. Root cause was operational, not code: the local `npm start` process had been running since 10:24, before `POST /api/chat/tasks/attachment` existed, so it answered 404 while the browser had already picked up the new `chat.js`. Fix = restart the server. Per the user's "don't make it slow" requirement, chat now shrinks images in the browser before upload for both image tasks and image messages (`shrinkImageForUpload` in `frontend/js/chat.js`): longest side capped at 1600px, re-encoded as JPEG q0.85 on a white background; GIFs, files under 300 KB, non-images and any decode/encode failure send the original unchanged; the result is used only if smaller. Also: `assignAttachmentTask` no longer re-fetches the thread/Tasks list when the socket is up (the route's `task:new` event already does), thumbnails get `decoding="async"`, and upload errors now include the HTTP status (a stale server shows as "(404)").
- Files: `frontend/js/chat.js`, `backend/scripts/test-chat-notify.js`
- Verification: `node --check frontend/js/chat.js`; `node scripts/test-chat-notify.js` 74 passed (14 new: JPEG re-encode + 1600x1200 cap + q0.85 + bitmap released for tasks and messages; GIF/small/PDF unchanged; decode-failure fallback; no duplicate refresh with the socket up); `npm test` 71 passed. Real Chrome, running the helper extracted from the served `chat.js`: a busy 4000x3000 PNG (5.9 MB) became a 1600x1200 JPEG of 430 KB in ~460 ms; GIF and small files returned unchanged. The white-background (transparent PNG) path was not exercised in a real browser.
- Commit(s): none


## 2026-09-11 - Require a fresh login on tab refresh and browser reopen
- What: Refreshing a protected page now sends that tab to `/login.html?next=<page>` with a "signed out because the page was refreshed" notice; after logging in it returns to that page. Per the user's choice this is per-tab only - other open tabs keep working, and nav links, Back/Forward, new tabs and typed URLs stay signed in. Closing the browser now ends the login because `glasafe_auth` became a session cookie (the JWT's 12h `exp` stays as the absolute cap).
- How: new `frontend/js/session-guard.js`, loaded synchronously in the `<head>` of the 9 protected pages (not `login.html`); on `performance` navigation type `reload` it hides the page, calls `window.stop()` (so page scripts/chat never start) and then `location.replace()`s to login - that order matters, `stop()` after `replace()` would cancel the redirect. No logout call, since the cookie is shared by all tabs. `login.html` honours `next` only if it matches a bare `/<page>.html` path (not `login.html`, no `//host`/schemes). `setAuthCookie` in `server.js` dropped `maxAge`; unused `SESSION_MAX_AGE` import removed.
- Limits: the refresh gate is a client-side per-tab lock, not a security boundary - the session stays valid on the device, so opening the URL in a new tab gets back in (by design). Chrome keeps session cookies across a restart when "Continue where you left off" or background mode is on, so browser-reopen logout holds under default settings only. If a different user logs in in the refreshed tab, other still-open tabs keep showing the previous user's name while their API calls act as the new user until reloaded.
- Files: `frontend/js/session-guard.js` (new), 9x protected `frontend/*.html` (`<head>` script tag), `frontend/login.html`, `backend/server.js`, `backend/test/sessionGuard.test.js` (new), `CLAUDE.md`
- Verification: real Chrome against a throwaway server serving the real guard - plain open ran the page, F5 went to `/login.html?next=%2Fpage.html` with the page's own script NOT run, in-app link and Back left alone. Local app: `/js/session-guard.js` served 200, login notice shows only with `next`. `npm test` 71 passed (5 new: reload/no-op/legacy-fallback, `next` whitelist incl. open-redirect attempts, guard present in all 9 `<head>`s and absent from login); `node scripts/test-chat-notify.js` 60 passed. Not verified with a real login (needs credentials): cookie showing Expires = Session, and a full quit/reopen of Chrome.
- Commit(s): none


## 2026-09-11 - Assign a staged chat image as a task
- What: In a 1:1 thread, staging an image no longer hides Assign Task; clicking it creates a task carrying the image (typed text becomes the task text and may be empty). New `POST /api/chat/tasks/attachment` (multipart, images only, sender must be a conversation member) stores the file under the same `chat-attachments/<conversationId>/` prefix and reuses `chat_messages`' existing attachment columns, then fans out `task:new` like the text route. `chatCore.getTasks()` now adds `attachment_url`; task bubbles and Tasks-tab rows render the thumbnail; caption-less tasks read "an image" / "Image task" / "📷 Image" in notifications. PDF/CSV staging still hides Assign Task; group threads still have no tasks. Upload key-build + multer error mapping extracted into `uploadChatAttachment()` / `chatUploadErrorMessage()`, shared with the attachment-message route. Completed image tasks keep the image reference in `chat_completed_tasks`.
- Files: `backend/server.js`, `backend/services/chatCore.js`, `backend/sql/add_chat_completed_task_attachments.sql` (new), `backend/sql/create_chat_completed_tasks.sql`, `frontend/js/chat.js`, `frontend/css/chat.css`, `backend/scripts/test-chat-notify.js`
- **Manual SQL (Supabase SQL editor), in this order:** 0) `add_chat_message_attachments.sql` if not already live (both image tasks and the updated function need `chat_messages.attachment_*`; it was already live on 2026-09-11, and the file now uses `add column if not exists` so re-running is harmless); 1) `add_chat_completed_task_attachments.sql`; 2) the `create or replace function complete_chat_task` block from `create_chat_completed_tasks.sql`. Reverse order breaks every task completion. App code does not depend on either - until they run, image tasks work but archive without the image.
- Verification: `node --check` on server.js / chatCore.js / chat.js; loaded `server.js` and confirmed the route is registered; `npm test` (66 passed); `node scripts/test-chat-notify.js` (60 passed, 17 new: thread + Tasks-tab rendering, Assign Task shown for image / hidden for PDF, FormData contents, caption-less notification text). Not exercised against live Supabase/Storage.
- Commit(s): none


## 2026-09-10 - Make URLs in chat messages clickable
- What: A URL pasted into a chat message rendered as inert plain text. Added `linkifyText()` in `frontend/js/chat.js`, applied to the plain-message bubble body after `escapeHtml()`, wrapping `http(s)://` URLs in `<a target="_blank" rel="noopener noreferrer">`; task bodies are untouched. Added a `.chat-message a` rule in `frontend/css/chat.css` (inherit bubble color, underline, `word-break: break-all`). Also fixed the group-creation modal's checkboxes being stretched by pages' bare `input { width: 100% }` rule, which pushed member names off-screen.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`
- Verification: `node --check frontend/js/chat.js`; `node scripts/test-chat-notify.js` (43 passed); a one-off jsdom check confirming the anchor/target/rel, `&` decoding, and that a pasted `<script>` renders as literal text. Known cosmetic edge: a URL wrapped in quotes or followed by punctuation picks up the trailing character into the href.
- Note: while live-testing the group migration against the local server (which uses the shared live Supabase), a real message "test message after fix" was sent to Rimi Banerjee and two real groups titled "ABC" (members Arjo Dey, Anal Kanti Roy) were created. These are visible to those users.
- Commit(s): none

## 2026-09-10 - Migrate the chat widget from 1:1 to group messaging
- What: Extended the existing 1:1 chat/Socket.IO widget to support named group conversations (multi-select creation, admin/member roles, stacked avatars + GROUP badge, sender-prefixed previews, sender-name-above-bubble + collapsible participant panel in group threads), while keeping chat tasks 1:1-only and read receipts a per-member watermark (not per-message), per decisions confirmed with the user. New additive-only schema: `chat_conversations` (with a `dm_key` unique index for race-safe 1:1 get-or-create) and `chat_conversation_members` (role/last_read_at/hidden_at), plus a nullable `conversation_id` on `chat_messages` and a one-time backfill of existing 1:1 threads into the new model - `recipient_id` was also relaxed to nullable since a group message has no single recipient. `chatCore.js` (1:1 tasks/legacy path) is left unchanged and un-deleted for rollback safety; a new `chatConversations.js` owns the conversation-scoped reads/writes, and `socket.js` now auto-joins each connection to its `conversation:<id>` rooms and broadcasts group sends to the room instead of two hardcoded per-user rooms.
- Files: `backend/sql/create_chat_conversations.sql` (new), `backend/sql/create_chat_conversation_members.sql` (new), `backend/sql/create_chat_messages.sql` (altered - not yet applied to Supabase, see hazard callout below), `backend/sql/create_chat_hidden_conversations.sql` (doc-only legacy note), `backend/services/chatConversations.js` (new), `backend/services/chatCore.js` (header comment only), `backend/services/socket.js`, `backend/server.js` (new/changed `/api/chat/conversations*` routes), `frontend/js/chat.js`, `frontend/css/chat.css`, `backend/scripts/test-chat-notify.js`, `backend/test/chatConversations.test.js` (new), `CLAUDE.md`.
- Verification: `cd backend && npm test` (66 passed, up from 58 - added `chatConversations.test.js`'s `dmKey`/`isConversationVisible` unit tests); `node scripts/test-chat-notify.js` (43 passed, up from the prior harness's count - added a `[GROUP]` case for multi-select creation, the GROUP badge/Assign-Task-hidden/participants-toggle states, and group-notification title/tag shape). `node scripts/test-work-ui.js` still fails at its pre-existing, unrelated `#csSection` line (documented broken before this session's work too). Not run: a live multi-tab/multi-browser check against a running server, since the new schema has not been applied to Supabase yet (see below) - do that as part of rollout, per the plan's verification section.
- Post-implementation review caught two gaps before they shipped: (1) the backfill never set `chat_conversations.last_message_at/body/sender_id`, which would have sorted every pre-existing thread to the bottom of the list and rendered its preview as empty/"1 Jan 70" - added a fourth backfill statement populating those three columns from each conversation's newest message. (2) `getThreadMessages()` now filters strictly by `conversation_id`, and tasks never set one - assigning a task from an open 1:1 thread would have silently stopped rendering it inline in that thread (still visible in the Tasks tab, just not the thread). Fixed by threading an optional `conversationId` through `chatCore.assignTask` / the `task:assign` socket event / `POST /api/chat/tasks` / `chat.js`'s `createTask`/`assignFromThread`, purely cosmetic - `recipientId` stays the one and only assignee.
- Files (review fixes): `backend/sql/create_chat_messages.sql`, `backend/services/chatCore.js`, `backend/services/socket.js`, `backend/server.js`, `frontend/js/chat.js`.
- Hazard: **the new/altered `backend/sql/*.sql` files have NOT been applied to Supabase yet.** Apply `create_chat_conversations.sql`, then `create_chat_conversation_members.sql`, then the `create_chat_messages.sql` ALTER (which makes `recipient_id` nullable and must land before any group message is sent) in the Supabase SQL editor before this code path is exercised against production data. `backend/sql/fix_chat_messages_indexes.sql` from the prior session is also still unapplied.
- Commit(s): none

## 2026-09-10 - Fix chat thread-header back arrow overlapping the Chat tab (Upload page)
- What: On the Upload page only, opening a chat thread made the back arrow + avatar + peer name spill out and visually overlap the "Chat" tab label instead of sitting beside it. Root cause: `.chat-tab-add` (the "+" button) had `flex: 0 0 auto` but no explicit `width`, so `index.html`'s own inline `<style>` (`button { width: 100% }` - the only one of the 9 pages with a bare width rule on `button`) stretched it to the full 382px panel width, starving `.chat-header-peer` (the row's designated shrinkable item) down to ~10px so its fixed-size children overflowed past it. Reproduced live via Chrome DevTools (`getBoundingClientRect`) rather than guessing - this file's back-arrow bugs have twice been misdiagnosed before (see 2026-09-08 entries below).
- Fix: added `width: auto` to `.chat-tab-add` in `frontend/css/chat.css`, matching the existing explicit-width defence already used by `.chat-compose-btn` and `.chat-conversation-remove` for the same class of page-reset collision.
- Files: `frontend/css/chat.css`; cache-bust bumped `?v=20260909` -> `?v=20260910` on all 9 pages that include it.
- Verification: `node backend/scripts/test-chat-notify.js` (35/35 passed, unaffected - this bug is layout-only, not caught by jsdom). Confirmed live in Chrome on `index.html`: `getBoundingClientRect()` for `#chatThreadBack`, `.chat-header-peer`, `.chat-tab[data-tab="chat"]`, and `#chatTaskAdd` now sit in non-overlapping order left to right; visually confirmed no overlap on `index.html` before and after.
- Commit(s): none

## 2026-09-10 - Repair double-encoded characters across the frontend pages
- What: `→ ₹ · — × • – ─` were rendering as `â†' â‚¹ Â· â€"` etc. on every page. The source files themselves were double-encoded (the original UTF-8 bytes had been decoded as CP1252 and re-encoded as UTF-8), so e.g. `→` was literally stored as the three characters `â † '`. Reversed the transform on the 106 affected runs across 7 pages. All pages already declared `<meta charset="UTF-8">`, so this was purely a file-content problem, not a browser/serving one.
- Why: introduced by commit `79c67cd` ("Add the chat widget with desktop notifications"), which rewrote these files through a tool that read them as CP1252 and wrote UTF-8. Guard against this by making sure any bulk rewrite of a frontend page preserves UTF-8 (in PowerShell, `Set-Content`/`Out-File` need an explicit `-Encoding utf8`).
- Files: `frontend/report.html` (77), `frontend/work.html` (12), `frontend/founder-dashboard.html` (10), `frontend/cs-workspace.html` (3), `frontend/cod-confirmation.html` (2), `frontend/abc-workspace.html` (1), `frontend/ops-workspace.html` (1)
- Verification: byte-level check that the repaired arrows are `E2 86 92`; re-scan reports 0 remaining double-encoded runs; the same detector run against `git show HEAD:` copies confirmed all 106 predated this session's work. `cd backend && npm test` (58 passed); `node scripts/test-chat-notify.js` (35 passed). Note `scripts/test-work-ui.js` fails at line 123 (`#csSection` null) both before and after this change - a pre-existing broken harness, verified against a pristine HEAD checkout.
- Commit(s): none

## 2026-09-10 - Lazy-load the chat widget
- What: `frontend/js/chat.js` loaded the full directory, conversations, unread counts, a tasks-badge seed, and a socket.io connection unconditionally on every authenticated page load. Restructured init so page load only mounts the icon, checks the current user, and fetches/polls the cheap unread-count endpoint; conversations, the directory, and the socket now connect on first chat-icon click (directory is loaded there too, not deferred to the New Message picker, since `peerName()` needs it to label any push notification and the socket can't exist before that same click); the Tasks tab keeps its existing re-fetch-on-open behavior instead of an eager seed call. Also wired real pagination into an open thread: `loadThreadMessages()` now requests `limit=20` (was the unbounded default) and a new scroll-near-top handler pages in older messages via the backend's existing `before` cursor.
- Files: `frontend/js/chat.js`; cache-bust `?v=` bumped on all 9 pages that include it (`abc-workspace.html`, `cod-confirmation.html`, `cs-workspace.html`, `founder-dashboard.html`, `index.html`, `ops-workspace.html`, `report.html`, `users.html`, `work.html`); `backend/scripts/test-chat-notify.js` updated to open+close the panel once during setup so the harness's "socket already live, panel closed" baseline still holds now that the socket connects lazily.
- Verification: `node backend/scripts/test-chat-notify.js` (35 passed, 0 failed, jsdom-only). No backend changes were needed - `GET /api/chat/threads/:peerId` already accepted `limit`/`before`.
- Commit(s): none

## 2026-09-10 - Fix chat query indexes causing full-table scans
- What: Diagnosed chat slowness to `chat_messages_thread_idx` being a functional (least/greatest) index that neither `getConversations()`'s plain OR filter nor `chatCore.threadFilter()`'s OR-of-ANDs can match, forcing a full sequential scan of `chat_messages` on every page load and every thread open. Replaced it with `(sender_id, recipient_id, created_at)` and `(recipient_id, sender_id, created_at)` composite indexes that match both query shapes, and parallelized `getConversations()`'s two independent DB calls with `Promise.all`.
- Files: `backend/sql/fix_chat_messages_indexes.sql` (new - not yet applied to Supabase), `backend/services/chatCore.js`
- Verification: `node --check backend/services/chatCore.js`; `cd backend && npm.cmd test` (58 passed). The new SQL has not been run against the live database yet - see hazard callout below.
- Commit(s): none

## 2026-09-09 - Remove the Vercel deploy
- What: Dropped the secondary Vercel deployment entirely. `vercel.json`, `api/index.js`, the repo-root `package.json` (which existed only to make `backend` an npm workspace for Vercel's bundler) and `skills-lock.json` were deleted, and the documentation that described them removed.
- Why: the Vercel deploy was already dead (`glasafe-chat.vercel.app` returns `DEPLOYMENT_NOT_FOUND`) and it could never run the features that matter most here - socket.io realtime chat needs a persistent server, and CSV/Shopify sync `spawn()` a child process. Render stays the only deploy.
- How: removed the ~45-line "Deployment (Vercel) - secondary, partial" section from `CLAUDE.md`, keeping the one note inside it that was actually about Render (the `x-render-routing: no-server` status warning, re-confirmed 2026-09-09) by relocating it into the Render section. Reworded the two `UPLOAD_DIR` comments in `server.js` that explained the tmpdir fallback as a Vercel accommodation - the fallback itself is kept, since it protects any read-only-filesystem host.
- Files: deleted `vercel.json`, `api/index.js`, root `package.json`, `skills-lock.json`; edited `CLAUDE.md`, `backend/server.js`.
- Verification: `npm test` 58/58 pass, `node scripts/test-chat-notify.js` 35/35 pass. No tracked file references Vercel any more apart from the harmless `.vercel` entry in `.gitignore` and the historical WORKLOG entries. Audited the full 115-file tracked set before publishing: no secrets (`.env*`, `.claude/`, `node_modules/`, `csv/`, `logs/` all ignored), `backend/.env.example` contains only placeholders, no stray binaries or build output.
- Note: `backend/package.json` is unaffected and remains the single source of truth for dependencies; Render installs and starts from `backend/`, so nothing about the Render deploy changes.

## 2026-09-09 - WhatsApp-style desktop notifications for chat
- What: Reworked the chat notification path so a new message raises a proper Windows desktop notification (bottom-right toast + Action Center entry) from any portal page whenever the window is minimised, backgrounded, or merely unfocused. Previously `notify()` was gated on `document.hidden` alone, carried no icon/tag/click handler, and permission was only ever requested by opening the chat panel - so a user who never clicked Chat silently got nothing.
- How: `notify()` replaced by a focus-based split (`windowIsFocused()` = `!document.hidden && document.hasFocus()`): unfocused raises an OS notification titled with the sender's name, body = the raw message text, icon = a canvas-rendered per-sender initials disc, `tag: chat-msg-<senderId>` + `renotify` for per-conversation stacking, and an `onclick` that focuses the window and opens that thread. Focused instead renders a richer clickable in-page card (`.chat-toast`) into PremiumUX's existing `.ux-toast-stack`, suppressed when that thread is already open. Cross-tab de-duplication claims the message id in `localStorage` - deliberately not `BroadcastChannel`, whose async delivery lets both tabs clear the check before either broadcast lands, giving one notification but two dings. Added an "Enable notifications" pill (permission `default`) and a blocked-permission hint (`denied`, pointing at Site settings rather than the address-bar allow toggle, which Chrome no longer offers once a site is denied). A claim is released again if the `Notification` constructor throws, so a platform refusal in one tab does not lock the others out of that message. `openChatPanel`/`closeChatPanel` lifted from a `wireEventListeners` closure to module scope so the notification click handler can reach them. `ensureToastStack` exported from `PremiumUX` rather than duplicated, per the shared-helper convention.
- Also: the three chat REST fallbacks (`POST /api/chat/messages`, `POST /api/chat/tasks`, `PATCH /api/chat/tasks/:id/complete`) emitted no socket event, so a message sent while the sender's socket was down reached the database but never the recipient - no badge, no notification. They now broadcast via a new `emitToUser()` exported from `services/socket.js`. `socket.on("connect")` re-reads unread counts and conversations on reconnect (not first connect) so the badge self-corrects after sleep/wake; deliberately no notifications for that backlog.
- Files: `frontend/js/chat.js`, `frontend/js/premium-ux.js`, `frontend/css/chat.css`, `backend/services/socket.js`, `backend/server.js`, new `backend/scripts/test-chat-notify.js`, cache stamps unified to `?v=20260909` across all 10 `frontend/*.html`, `CLAUDE.md`.
- Scope: intentionally page-scoped only. No Service Worker, Web Push, VAPID keys, or `push_subscriptions` table - notifications need a portal tab open somewhere, which is what was asked for. socket.io is the delivery channel, so this is Render-only; it cannot work on Vercel.
- Verification: new `node scripts/test-chat-notify.js` jsdom harness, 35/35 pass - covers the unfocused/hidden/focused splits, own-message suppression, thread-open suppression, notification title/body/tag/renotify shape, click-to-open-thread, task parity, the permission pill and denied hint, reconnect quiet, claim release when the constructor throws, and the two-tab dedup (one message across two tabs sharing a storage object = exactly one notification). `npm test` 58/58 pass. Canvas avatar verified in real Chrome (jsdom has no canvas): valid 96x96 PNG data URL, ~5KB, decodes as an image. New CSS eyeballed in Chrome against the real stylesheet. Server boots and serves `/js/chat.js?v=20260909` (200). `scripts/test-work-ui.js` fails at line 123 - confirmed pre-existing by re-running it on stashed HEAD, not caused by this change.
- Not done: Windows Action Center placement and the notification sound are the OS's, not ours - untestable from here and dependent on Chrome being enabled under Windows Settings > Notifications with Do Not Disturb off. End-to-end two-user delivery was not exercised: both deploy hosts are down (`glasafe-ops-2.onrender.com` -> `x-render-routing: no-server`, `glasafe-chat.vercel.app` -> `DEPLOYMENT_NOT_FOUND`) and it needs two logged-in sessions. Note `Notification.permission` is currently `denied` for `localhost:5000` in the local Chrome profile - it must be allowed there before any manual test will show anything.
- Adjacent bug left alone: `services/socket.js` and `server.js` each declare their own `onlineUsers` Map and only the socket one is written to, so `GET /api/chat/directory` and `/api/chat/conversations` always report `online: false`; presence dots only light up via the `presence:update` event.
- Commit(s): (uncommitted)

## 2026-09-08 - Publish local snapshot to backend-dot Chat branch
- What: Pushed the same local snapshot to the `Chat` branch of `backend-dot/Glasafe-OPS-OFD-NDR-RTO`. `Chat` already existed at `7963b9e`, the exact commit `newrepo/main` points at, so this graft produced a clean single commit containing only the additive work: the socket.io chat widget (`backend/services/{socket,chatCore,authCore}.js`, `frontend/js/chat.js`, `frontend/css/chat.css`, three chat SQL files), the Vercel deploy config (`vercel.json`, `api/index.js`, root workspace `package.json`, `uploadDir` tmpdir fallback), and docs.
- How: same graft mechanic as the Sub-1 entry below - `git checkout -b chat-push newrepo/Chat`, `git read-tree -u --reset main`, one commit, fast-forward `git push newrepo chat-push:Chat`. No `--force`; `Chat`'s history is intact and this sits directly on top of it.
- Files: no source changes; published commit `2ee3060`.
- Verification: `git diff --stat main HEAD` on the graft branch was empty (tree byte-identical to local `main`); the staged diff showed 28 files, 3112 insertions and no deletion of upstream SQL (unlike the Sub-1 push, since `Chat` is at main HEAD); push reported `7963b9e..2ee3060 chat-push -> Chat`; `git ls-remote --heads newrepo Chat` confirms `2ee3060`.
- Note: the three chat SQL files are shipped but still NOT applied to Supabase - task completion and the conversations list stay broken on any deploy of this branch until they are run in the SQL editor. See the 2026-09-08 diagnosis entry below.
- Commit(s): 2ee3060 Add the chat widget and Vercel deploy configuration

## 2026-09-08 - Publish local snapshot to backend-dot Sub-1
- What: Pushed the current local state to the `Sub-1` branch of `backend-dot/Glasafe-OPS-OFD-NDR-RTO` (the `newrepo` remote). Local history is a zip-snapshot rooted at its own `Initial commit` and shares no merge base with that repo, so a direct push would have been rejected and a force-push would have replaced Sub-1's history. Instead grafted: branched from `newrepo/Sub-1`, `git read-tree -u --reset main` to swap in the local tree, one commit, fast-forward push. Sub-1's prior commits are intact.
- Safety checks before pushing: `git merge-base --is-ancestor newrepo/Sub-1 newrepo/main` confirmed Sub-1 has no unique commits; the local tree was confirmed a content-superset of `newrepo/main` HEAD (the `agentRole` workspace-save fix from 7963b9e and the `hasCurrentCaseEditAccess` helper from 6a70661 are both present locally), and the `backend/sql/*.sql` one-off files that Sub-1 has and local lacks were verified as deleted upstream in dcb5948, not lost here.
- Files: no source changes; two commits published - `dc84690` (pending chat-widget work) and `933bb92` (graft commit on Sub-1).
- Verification: `git diff --stat main HEAD` on the graft branch was empty (tree identical to local main); push reported `41810b8..933bb92 sub1-push -> Sub-1`; `git ls-remote --heads newrepo Sub-1` confirms `933bb92`.
- Note: `origin` (AnweshSarkar007/Glasafe-Chat) was not touched - per CLAUDE.md only the user pushes there.
- Commit(s): dc84690 Chat widget restyle and back-arrow sizing fix; 933bb92 Bring Sub-1 up to the current local snapshot

## 2026-09-08 - Root cause: premium-ux.css floors every button at 88x40 (chat back arrow)
- What: The chat thread-header back arrow rendered as a wide rectangle no matter what `width`/`height` `.chat-header-back` was given. Four rounds lowered it 24 -> 20 -> 14 -> 10px with no visible change, and it was twice misdiagnosed here as a stale-stylesheet problem. It was neither.
- Root cause: `frontend/css/premium-ux.css:99-110` sets `min-height: 40px; min-width: 88px` on a selector list starting with a bare `button`. A `min-*` floor clamps the used size regardless of selector specificity, so the arrow resolved to 88x40 (2.2:1 - the rectangle the user kept reporting) and every width/height edit was inert. Measured directly: computed `min-width: 88px / min-height: 40px`.
- Fix: `.chat-header-back` now sets `min-width: 0; min-height: 0` alongside `width/height: 14px` and `font-size: 11px`. This mirrors the defence `.chat-conversation-remove` has carried since the widget shipped - its `min-width: 0; width: auto; height: auto` exists for this exact reason, which is corroborating evidence rather than coincidence.
- Verification method (the important part): the earlier harness loaded `chat.css` in isolation, so it could not see the `premium-ux.css` floors and reported a false "10x10, square: true". Rebuilt it to link the real cascade in a real page's order - `premium-ux.css`, `workspace-theme.css`, `chat.css`, then `work.html`'s inline `<style>`. It reproduced the bug first (88x40) before the fix and reports 14x14 square with `min-w/min-h: 0px` after. Row `scrollWidth` 382 in a 384px panel, tabs unclipped, "+" fully visible.
- Side effect: freeing ~74px let the peer name reappear - it had been squeezed to 0px width, which is why the user's screenshots showed an avatar and no name.
- Sizing follow-up: with the floors defeated, width/height finally take effect. Set to 14x14 first, then to 28x28 (border-radius 6px, 14px glyph) to match the size the user marked on a screenshot - it now reads at the same visual weight as the 22px header avatar. Re-measured: 28x28 square, row scrollWidth 382 in a 384px panel, tabs unclipped, "+" visible, peer name still 49px unclipped (the two tabs absorbed the extra 14px down to their own 88px floor).
- Files: `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260920 -> 20260922), `docs/WORKLOG.md`
- Verification: `npm test` 58/58; 18/18 cache-bust occurrences on the new stamp.
- Open follow-up: the same 88x40 floors still apply to `.chat-tab`, `.chat-tab-add`, `.chat-toggle`, `.chat-send-btn` and `.chat-compose-btn` (each tab measures min-width 88px). This is very likely the true cause of the earlier "+ button vanishing" entry below - the fix recorded there (making `.chat-header-peer` the shrinkable item) only masked it by letting the peer name clip to 0, and it was validated against the same blind harness. Not changed here; worth a deliberate pass.
- Commit(s): pending
## 2026-09-08 - Back arrow down to 10x10 (user edit) + cache-bust bump
- What: The user shrank `.chat-header-back` themselves from 14x14 to 10x10 (font-size 12px -> 8px, border-radius 4px -> 2px, plus `align-self: center`) so the control occupies a smaller square. The rule is the only place that sizes the button - no page override exists - so the edit is complete on its own. The remaining work was purely the shared-asset cache-bust the convention requires, since the browser was still serving the previous stylesheet.
- Files: `frontend/css/chat.css` (user edit), 9x `frontend/*.html` (chat asset cache-bust 20260919 -> 20260920), `docs/WORKLOG.md`
- Verification: grepped `.chat-header-back` across `frontend/` to confirm the single rule is authoritative; 18/18 stamp occurrences on the new version.
- Commit(s): pending

## 2026-09-08 - Square back arrow; shrink the NAME under pressure, never the tab labels
- What: Follow-up to the entry below, which fixed the vanishing "+" but by the wrong means. Putting `min-width: 0` on `.chat-tab` made the tab labels the shrinkable item, so "Tasks" started rendering as "Ta...". The user's priority is the opposite: tab labels and the "+" must always stay whole, and the peer name is the thing allowed to clip. Also made the back arrow an actual square - it had been left 12x20.
- Fix: moved the shrinking to where it belongs. `.chat-header-peer` is now `flex: 0 1 auto` with `min-width: 0` (was `0 0 auto`), and `.chat-header-name` gained `min-width: 0`. `.chat-tab` went back to having no `min-width: 0` and no ellipsis, so the flex default of `min-width: auto` floors each tab at its own label width. Because flex shrinkage is weighted by flex-shrink x flex-basis and the tabs use `flex: 1` (basis 0%), their weight is zero - every pixel of negative free space lands on the peer block instead. `.chat-tab.active::after` went back to `bottom: -1px` now that the tab no longer clips its overflow. `.chat-header-back` is 14x14.
- Verification: measured, not guessed. The Chrome extension was still unresponsive, so this was rendered with the Chrome binary directly in headless mode (`--headless=new --screenshot` / `--dump-dom`) against a three-case harness - list view, thread with a short name, and a worst case with a 30-character name plus a 2-digit badge. In all three: row `scrollWidth` 384 against a 386px panel (no overflow), both tab labels report `clipped: false`, the "+" is fully inside the panel, and the back arrow measures 14x14. Only the long name reports `clipped: true`, which is the intended trade. `npm test` 58/58; jsdom harness 26/26.
- Files: `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260918 -> 20260919), `docs/WORKLOG.md`
- Note for future work: headless Chrome via the installed binary is a reliable fallback for visual/layout verification when the browser extension is not cooperating, and it measures geometry far more precisely than reading a screenshot.
- Commit(s): pending

## 2026-09-08 - Shrink the back arrow further; fix the "+" button vanishing on Tasks
- What (1): Shrunk `.chat-header-back` from a 20x20 box to 12px wide (kept 20px height for a comfortable click target) per the user's request that it "take half the space."
- What (2), the real bug: the user reported the tab-row "+" (new personal task) genuinely missing when a thread is open and the Tasks tab is active - confirmed real, not a screenshot crop. Root cause: `.chat-tab` uses `flex: 1` but never set `min-width: 0`. Flex items default to `min-width: auto`, which floors an item at its content's width and overrides `flex-shrink` - so once the header-peer block plus the "Tasks 2" badge needed more room than the 384px panel had, the two tabs refused to shrink, the row's total content exceeded the panel width, and `.chat-panel`'s own `overflow: hidden` silently clipped the trailing `.chat-tab-add` button instead of the tabs compressing to make room. Not a page-specific override (checked `work.html`, `index.html`, `login.html`, `users.html` for a bare `button` rule that could be inflating width - none did; the bug was self-contained in `chat.css`).
- Fix: added `min-width: 0` plus `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` to `.chat-tab`, so it can now shrink below its label's natural width and truncates gracefully instead of the row overflowing. That in turn meant `.chat-tab.active::after` (the underline), previously `bottom: -1px` to sit just outside the tab's own box, would now get clipped by the tab's new `overflow: hidden` - moved it to `bottom: 0` to keep it inside.
- Files: `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260917 -> 20260918), `docs/WORKLOG.md`
- Verification: `npm test` 58/58, unchanged. `node --check frontend/js/chat.js`. Re-ran the jsdom regression harness (26/26) - unaffected, since this is CSS-only. **NOT visually confirmed this round** - the Chrome extension connection was unresponsive across screenshot, zoom, javascript_tool, and browser_batch calls (all returned "Couldn't determine which page this action targets") through a fresh tab group and a real page load, so the fix is reasoned from the CSS box model rather than rendered and measured. The user should confirm in the live app (already running on `localhost:5000`, serving these files directly - no restart needed) that the "+" now stays visible with a thread open on the Tasks tab.
- Commit(s): pending

## 2026-09-08 - Shrink the thread header so the tab row barely shifts
- What: Opening a thread inserts a back-arrow + avatar + name block ahead of the Chat/Tasks tabs in the same row, pushing the tabs right. The user flagged this from a screenshot - the block was ~190px (24px back button + 28px avatar + up to 112px name + gaps/padding), a large, visible jump versus the tab position in the conversation list. Given a choice between moving the peer info to its own row (zero tab movement) or capping the single-row shift to something small and fixed, the user picked the latter.
- Fix: shrunk every dimension of `.chat-header-peer` in `frontend/css/chat.css` - back button 24px -> 20px, header avatar switched to the existing `chat-avatar-sm` size (28px -> 22px, same pairing already used on conversation/directory rows), gaps 6px -> 4px, padding tightened, and the name's `max-width` cut from 112px to 56px (so "Anshul Choukany" clips to roughly "Anshul..."). Block width drops from ~190px to ~115px - about 40% less shift, and still a fixed amount regardless of name length since it is capped by `max-width` + ellipsis, not by content.
- Files: `frontend/css/chat.css`, `frontend/js/chat.js` (one class added to the header avatar span), 9x `frontend/*.html` (chat asset cache-bust 20260916 -> 20260917), `docs/WORKLOG.md`
- Verification: `npm test` 58/58, unchanged. `node --check frontend/js/chat.js`. Re-ran the jsdom regression harness (26/26, unchanged pass count) - the completion flow still fires correctly since this only touches sizing on the same template. Visually re-checked in Chrome against the static preview: "Chat" now starts ~115px later in the thread-open panel than in the no-thread panel, down from ~190px before, with the back arrow, avatar, and clipped name still legible and the tabs/"+" comfortably spaced.
- Commit(s): pending

## 2026-09-08 - Remove-conversation "x" now removes immediately, no confirm step
- What: The hover "x" on a conversation row used to reveal a Remove/Cancel confirm pair (two clicks). Per the user's explicit request it now removes on the first click, matching the mockup from the restyle earlier the same day. `hideConversation` itself is unchanged - it only hides the conversation from this user's list, deletes no messages, and the thread comes back in full the moment it is reopened from the compose picker - so this is a low-risk simplification, not a new destructive action.
- Files: `frontend/js/chat.js` (dropped the `data-act` ask/yes/no branching and the `.chat-conversation-confirm` markup), `frontend/css/chat.css` (dropped the now-dead confirm-pair rules; the lone `x` keeps its hover-reveal), `docs/WORKLOG.md`
- Verification: `npm test` 58/58, unchanged. `node --check frontend/js/chat.js`. Extended the same jsdom harness from the restyle entry: confirms the button carries no `data-act`, no `.chat-conversation-confirm` remains in the DOM, and a single click fires `DELETE /api/chat/conversations/<peerId>` immediately (26/26 checks, up from 24). Visually re-checked in Chrome against the static preview.
- Commit(s): pending

## 2026-09-08 - Restyle the chat widget to the new design
- What: Visual redesign of the chat widget to match a supplied mockup. The thread header (back arrow, new initials avatar, peer name) merged into the tab row so header and Chat/Tasks tabs share one line; the active tab is now marked by a blue underline only, with no background swap; message bubbles rounded (6px -> 14px); task cards became neutral rounded cards whose state reads from a custom green-tick checkbox plus a colour-coded Open/Done pill, replacing the amber left-border and the full-green done card; the composer went from a textarea with two identical stacked buttons to a full-width textarea above an outlined "Assign Task" and a filled blue "Send".
- Scope: presentation only. No route, RPC, socket-event or auth change. Every element id and the checkbox `data-task-id` are untouched, so the completion flow fixed earlier the same day (`markTaskDone` / `wireTaskCheckboxes` / `revertTaskCheckbox`) binds exactly as before. The only non-markup JS is one id added to the `showChatSubview` thread pane list (so the peer header shows and hides with the thread) and a new `initials()` helper.
- Decisions confirmed with the user: keep the Chat/Tasks split as-is rather than interleaving tasks into the message thread; adopt the two-button composer from the mockup rather than reskinning the existing pair.
- Design note: status colour moved onto the checkbox and pill and off the card body. A fully green completed-task card visually dominated the thread, and the mockup shows completed tasks on the same neutral card as open ones.
- Files: `frontend/js/chat.js`, `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260915 -> 20260916), `docs/WORKLOG.md`
- Verification: `npm test` 58/58, unchanged. `node --check frontend/js/chat.js`. A throwaway jsdom harness (scratchpad, not committed) drove the widget with stubbed fetch and no socket: 24/24 checks covering markup structure, avatar initials, status pills, both composer buttons, thread open/back visibility, and critically a **regression check that ticking a task still fires `PATCH /api/chat/tasks/<id>/complete` with the right id and raises no error toast**. That harness caught a real bug: the initials regex lost its backslash during patching (`/s+/`, splitting on the letter s) and would have produced wrong initials for any name containing an s.
- Visually verified in Chrome against a static preview harness (widget markup + the real chat.css, served locally; no login needed): all three states render as designed - thread with avatar header and blue tab underline, conversation list with initials avatars, and the Tasks tab. One fix came out of it: the peer name was truncating at 84px while the row had spare width, now 112px so a full name like "Anshul Choukany" fits.
- Commit(s): pending

## 2026-09-08 - Diagnose "mark task as done": the chat SQL was never applied
- What: Ticking a task showed an error toast and the task stayed open. Not a code defect - the whole path (checkbox -> socket `task:complete` -> `chatCore.completeTask` -> `complete_chat_task` RPC) is correct, but neither of the two chat SQL files had ever been run against Supabase. Probed live: `chat_messages` and `employee_users` exist, while `chat_completed_tasks` and `chat_hidden_conversations` return `PGRST205` and `complete_chat_task` returns `PGRST202` at every arity. **This supersedes nothing - it CONFIRMS the warning at the 2026-09-07 entry below, which is still accurate.** A second feature is dead for the same reason: `getHiddenConversations` throws on the missing table and `getConversations` awaits it, so `GET /api/chat/conversations` currently 500s and the whole Messages list is broken, not just task completion.
- Fix (user action, not done by this session): paste `backend/sql/create_chat_completed_tasks.sql` lines 1-91 and all of `backend/sql/create_chat_hidden_conversations.sql` into the Supabase SQL editor. Per the CLAUDE.md hazard there is no migration runner. The optional backfill at lines 94-118 deletes production rows and was left commented out; 12 legacy `task_status='done'` rows still sit in `chat_messages`.
- Also changed: `markTaskDone` discarded the real error (`res.error` from the socket ack, `err.message` from `apiJson`) behind a fixed string, which is why the failure produced no diagnosable text - it now names the reason. And `wireTaskCheckboxes` disables the checkbox optimistically while the failure branch called only `renderTasksList()`, so a tick from a thread bubble stayed ticked and greyed over a write that never happened; a new `revertTaskCheckbox()` redraws both surfaces.
- Trap worth remembering: `supabase.from(t).select("*", { head: true, count: "exact" })` returns `error: null` for a table that does not exist, because a HEAD response carries no error body. It reported both missing tables as EXISTS. Probe schema with a real `select("*").limit(1)`.
- Files: `frontend/js/chat.js`, 9x `frontend/*.html` (chat asset cache-bust 20260914 -> 20260915), `docs/WORKLOG.md`
- Verification: `npm test` 58/58, unchanged. `node --check frontend/js/chat.js`. Cache-bust confirmed at 18/18 occurrences on the new stamp, 0 left on the old. **End-to-end ticking is NOT verified** - it cannot work until the SQL above is applied. After applying, the check is that `complete_chat_task` with an all-zeros uuid returns `P0001 | Task not found` instead of `PGRST202` (writes nothing), then a real tick moves open tasks 7 -> 6 and adds one `chat_completed_tasks` row.
- Commit(s): pending

## 2026-09-08 - Vercel deploy live
- What: Got `https://glasafe-chat.vercel.app` serving the app. Two real defects were found from runtime function logs (not the build log, which showed success both times). First, `installCommand: npm install --prefix backend` installed into `backend/node_modules`, but Vercel's function bundler packages only the root `node_modules`, so the function shipped with zero dependencies (`Cannot find module 'dotenv'`); fixed by declaring `backend` as an npm workspace so deps hoist to the root. Second, multer's `DiskStorage` runs its own `mkdirSync` on `dest`, so wrapping our own `mkdirSync` in try/catch was not enough and the function still crashed at module load on the read-only filesystem; `uploadDir` now falls back to `os.tmpdir()`. Set `UPLOAD_DIR=/tmp/uploads` in the Vercel production env.
- Files: `package.json`, `vercel.json`, `backend/server.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `npm test` (58 pass, 0 fail). Live: `/health` 200 `{"success":true,"status":"ok"}`, `/` 200 (Glasafe Login), `/login.html` 200, `/css/premium-ux.css` + `/js/premium-ux.js` + `/js/helpers.js` 200 (confirms `includeFiles` bundled the frontend tree), `/work.html` 302 to login when unauthenticated, and `POST /api/auth/login` with bad credentials returns 401 `{"success":false,"error":"Invalid email or password"}` - confirming Supabase connectivity, not just static serving.
- Commit(s): 6ef5c5d Make the Vercel deploy actually run

## 2026-09-08 - Publish to Vercel: fix build output and surface env failure
- What: Pushed the Vercel config and drove the deploy to the point where the function builds and runs. Two follow-on defects were found and fixed from real deploy evidence: an explicit `buildCommand` (even a no-op echo) made Vercel treat the project as a static build and skip zero-config `api/` detection, so no function was created (`/frontend/login.html` 200 while `/health` 404); and `engines.node` 20.x is deprecated per the build log. Also moved the missing-env-var log above the first service require, since `services/authCore.js` builds a Supabase client at its own module load and `createClient` throws an opaque `supabaseUrl is required.` before any later check could run. Deploy is still failing pending Supabase/JWT env vars being set in the Vercel dashboard.
- Files: `vercel.json`, `package.json`, `backend/server.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `npm test` (58 pass, 0 fail); cold-start repro with empty env now logs `[startup] Missing required environment variables: ...` before the throw; live probes: pre-fix `/frontend/login.html` 200 + `/health` 404 (no function), post-fix `/health` 500 `FUNCTION_INVOCATION_FAILED` (function exists, crashes on env). Render host `glasafe-ops-2.onrender.com` returns `x-render-routing: no-server` - no service bound, and this predates the push.
- Commit(s): 6f98813 Add Vercel deploy configuration; e03719d Fix Vercel build: drop buildCommand so api/ is detected; 0546003 Name missing env vars before the first client construction

## 2026-09-08 - Add Vercel deploy configuration
- What: Vercel deploys 404'd on every path because the repo root had no `package.json` and no `vercel.json`, so there was nothing for Vercel to install, build, or route. Added a serverless entrypoint that imports the exported Express app, a root manifest, and routing/bundling config; made the multer upload-dir creation non-fatal (it crashed module load on a read-only FS) and guarded the socket.io client call for hosts that serve no websocket server. Render deployment is unchanged.
- Files: `vercel.json`, `api/index.js`, `package.json`, `backend/server.js`, `frontend/js/chat.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `npm test` in `backend/` (58 pass, 0 fail); `node --check` on all three changed JS files; smoke test importing `api/index.js` as a bare handler (no `listen`) and requesting `/health` 200, `/` 200, `/login.html` 200, `/css/premium-ux.css` 200, `/js/chat.js` 200, `/work.html` 302 to login, `/socket.io/socket.io.js` 404 as expected.
- Commit(s): 6f98813 Add Vercel deploy configuration

## 2026-09-07 - Document chat feature
- What: Added a chat-only README covering direct messages, task assignments, unread state, presence, conversation dismissal, REST endpoints, Socket.IO events, database tables, and setup.
- Files: `README.md`, `docs/WORKLOG.md`
- Verification: Reviewed the documented flows against `backend/services/chatCore.js`, `backend/services/socket.js`, `backend/server.js`, `frontend/js/chat.js`, and the three chat SQL files.
- Commit(s): fe16cce Document chat features

## 2026-09-07 - Publish repository to GitHub
- What: Created the initial repository commit from the current working tree and pushed the `main` branch to the configured GitHub remote.
- Files: Repository contents; `.gitignore` excludes local environment files and generated dependencies.
- Verification: Confirmed the `origin` remote points to `https://github.com/AnweshSarkar007/Glasafe-Chat.git`; verified local `.env` files and `node_modules` are ignored.
- Commit(s): 6264119 Initial commit

---

## 2026-09-15 - Restrict Team Performance FRT to WhatsApp
- What: Updated Kwikengage assignment ingestion and Team Performance so FRT averages include only rows with `channel = whatsapp`; Assigned and Resolved remain channel-independent. Added a safe `channel` column addition for the existing assignment table.
- Files: `backend/scripts/sync.js`, `backend/sql/kwikengage_agent_assignments.sql`, `backend/sql/get_team_performance_dashboard.sql`, `docs/WORKLOG.md`
- Verification: `node --check scripts/sync.js`; `node --check services/kwikengageAssignments.js`; `npm.cmd test` (61 passing); `git diff --check`. Live SQL and reimport intentionally not run.
- Commit(s): not committed

## 2026-09-15 - Isolate WhatsApp FRT from email
- What: Analyzed the latest 14 Sep agent export by channel. Confirmed current FRT includes both WhatsApp and email; WhatsApp-only averages are approximately 00:01:03 for Saptarishi and 00:00:47 for Rimi, while email rows materially inflate the combined values.
- Files: `tellephant-logs-agent_report-bM9vE.csv`, `backend/sql/get_team_performance_dashboard.sql`, `backend/sql/kwikengage_agent_assignments.sql`, `docs/WORKLOG.md`
- Verification: Channel-level CSV aggregation; no code, SQL, or data reimport executed.
- Commit(s): not committed

## 2026-09-15 - Align Kwikengage resolved and CSAT metrics
- What: Changed Team Performance Resolved to use the Kwikengage agent-report `resolved` flag within the assignment-date cohort. CSAT imports now retain agent and rating timestamps, and the dashboard joins/ranges ratings using those CSAT fields; Glasafe COD calculations remain unchanged because they use order facts.
- Files: `backend/scripts/sync.js`, `backend/sql/get_team_performance_dashboard.sql`, `docs/WORKLOG.md`
- Verification: CSV prediction for 2026-09-14 (`85/86` resolved; Saptarishi one CSAT rating and Rimi three); `node --check scripts/sync.js`; `node --check services/kwikengageAssignments.js`; `npm.cmd test` (61 passing); `git diff --check`. Live SQL and reimport intentionally not run.
- Commit(s): not committed

## 2026-09-15 - Reconcile latest Kwikengage exports
- What: Compared the latest agent-report and CSAT CSVs against the 14 Sep Team Performance output and live COD facts. Confirmed Assigned and FRT already match the native report; identified Resolved as a boolean-versus-resolution-timestamp mismatch and CSAT as an importer/join-key issue. Glasafe COD values are sourced from order facts and are not comparable to Kwikengage’s COD section.
- Files: `tellephant-logs-agent_report-bM9vE.csv`, `tellephant-logs-csatRatingBulkExport-wZTZi.csv`, `backend/sql/get_team_performance_dashboard.sql`, `backend/scripts/sync.js`, `docs/WORKLOG.md`
- Verification: CSV aggregation for 2026-09-14; read-only Supabase checks of report-order COD attribution; no code, SQL, or data reimport executed.
- Commit(s): not committed

## 2026-09-14 - Preserve Kwikengage agent assignment history
- What: Implemented assignment-level Kwikengage ingestion so transferred tickets are no longer overwritten by ticket-level deduplication. Team Performance now reads assignment history, calculates FRT from assignment-to-first-agent-message timestamps, and retains ticket-level CSAT compatibility.
- Files: `backend/services/kwikengageAssignments.js`, `backend/scripts/sync.js`, `backend/sql/kwikengage_agent_assignments.sql`, `backend/sql/get_team_performance_dashboard.sql`, `backend/test/kwikengageAssignments.test.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check services/kwikengageAssignments.js`; `node --check scripts/sync.js`; `npm.cmd test` (61 passing); `git diff --check`. Live SQL was not applied and no reimport was run.
- Commit(s): not committed

## 2026-09-14 - Diagnose Kwikengage team-performance discrepancy
- What: Compared the supplied 12 Sep Kwikengage agent CSV, importer, Team Performance SQL, and live Supabase RPC. Confirmed that ticket-level deduplication by `ticket_id`, timestamp-based Assigned/Resolved filters, and untrimmed native-platform comparison explain the discrepancy; no application code was changed.
- Files: `agent report.csv`, `backend/scripts/sync.js`, `backend/sql/get_team_performance_dashboard.sql`, `frontend/report.html`, `docs/WORKLOG.md`
- Verification: CSV aggregation; live read-only `kwikengage` and `get_team_performance_dashboard_v2` queries for 2026-09-12; `git diff --check`.
- Commit(s): not committed

## 2026-09-07 - Completed-task archive + remove people from the message list
- What (1): Ticking a task now removes it from `chat_messages` entirely - gone from the Tasks tab AND the chat thread - and writes the record to a new `chat_completed_tasks` archive table (id counts from 1; people stored as names, not uuids, so the table reads without joins). No UI reads the archive. Reverses the earlier "done tasks stay listed in light green" behaviour.
- What (2): Each conversation row in the Chat tab gets a hover `x` with an inline Remove?/Cancel confirm. Removing hides that person from your list only via a new `chat_hidden_conversations` table - **no message is deleted**. Reopen the thread from the compose picker and the full history is intact; any new message in either direction brings the conversation back automatically (`hidden_at` is a timestamp, not a boolean).
- Design notes: archiving is an insert plus a delete, which supabase-js cannot do in one transaction, so the move lives in a `complete_chat_task()` plpgsql function with `FOR UPDATE` - a split across two client calls could duplicate the task or lose it outright. That function returns `jsonb` rather than the table row because `socket.js` needs `sender_id`/`recipient_id` to route notifications, and those columns deliberately do not exist on the archive.
- Accepted consequence: a conversation whose only history was one assigned task disappears from the chat list once that task is archived - there are no messages left in it. The person stays reachable via compose.
- Files: `backend/sql/create_chat_completed_tasks.sql` (new), `backend/sql/create_chat_hidden_conversations.sql` (new), `backend/services/chatCore.js`, `backend/server.js` (DELETE /api/chat/conversations/:peerId), `backend/services/socket.js` (comment only), `frontend/js/chat.js`, `frontend/css/chat.css`, 9x `frontend/*.html` (cache-bust 20260913 -> 20260914), `CLAUDE.md` (table/RPC lists, sql file count corrected 42 -> 39).
- Verification: `npm test` 58/58, unchanged. **The two SQL files have NOT been applied** - confirmed against live Supabase that `chat_completed_tasks`, `chat_hidden_conversations` and `complete_chat_task` do not yet exist, so both features are inert until the user pastes them into the Supabase SQL editor. Nothing else is verified end to end yet; the optional backfill of the 12 pre-existing done rows is left commented out and was NOT run.
- Commit(s): not committed (user to push)

## 2026-09-07 - Chat list shows recent conversations, compose button for new ones
- What: The Chat tab no longer lists every active employee. It now shows only people the user has actually exchanged messages with, most recently messaged first, with a last-message preview ("You: ..." / "Task: ..."), presence dot, unread badge and relative time. Empty when the user has never messaged anyone. A new envelope-with-plus compose button (inline SVG, in a "Messages" header row) opens a searchable picker - the only place the full roster now appears.
- Backend: new `chatCore.getConversations(userId)` - scans the newest 500 rows involving the user and folds them to one row per peer in Node (no RPC, so no manually-applied SQL migration). Personal (+) tasks are excluded since their sender and recipient are the same person. New `GET /api/chat/conversations` enriches each row with name/designation/online, reusing the same pattern as `/api/chat/directory`.
- Also: `openThread` now takes `(peerId, name)` rather than an employee object - conversation rows key on `peerId` and would have silently set `currentThread.id` to undefined. Added a `showChatSubview("list"|"picker"|"thread")` helper so the three panes stop fighting each other. Replaced the four hand-written `[hidden]` guards with one `.chat-widget [hidden] { display: none !important; }` rule, since this widget had shipped that same CSS bug three times.
- Files: `backend/services/chatCore.js`, `backend/server.js`, `frontend/js/chat.js`, `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260912 -> 20260913)
- Verification: `npm test` 58/58, unchanged. `getConversations` exercised directly against live Supabase: 7 conversations newest-first for a seeded account, `[]` for a fresh user id. In-browser on `work.html`, page-text extraction confirmed the panel renders "Messages" plus exactly the two conversations that account has - not the 12-person roster - newest first, with the "You:" prefix and relative timestamps. NOT visually verified (Chrome extension became unresponsive - shifting coordinate frames, clicks not landing): the compose button's SVG rendering, the picker and its search filter, and the empty-state rendering.
- Commit(s): not committed (user to push)

## 2026-09-07 - Chat: new-task row now opens only on (+) and closes on save
- What: The Tasks tab's "New task..." input row was hidden only *after* `await createTask(...)` returned, so it stayed on screen for the whole network round trip and stayed open indefinitely if that call was slow or threw. It now closes synchronously the moment Save (or Enter) is pressed. Added a `hideNewTaskRow()` helper and called it from every path that isn't the (+) button - view switches, closing the panel, and Escape - so (+) is the only thing that can open the row.
- Files: `frontend/js/chat.js`, 9x `frontend/*.html` (chat asset cache-bust 20260911 -> 20260912). No CSS or backend change.
- Verification: `node --check` clean; confirmed (+) is the sole `hidden = false` site and that it runs after `switchToView()` clears the row. Behaviour confirmed in the browser by the user.
- Commit(s): not committed (user to push)

## 2026-09-07 - Chat: replace @assign syntax with an Assign button
- What: Removed the `@assign "task"` typed syntax. Tasks are now created by typing the text normally and clicking a new **Assign** button, stacked directly below **Send** in the composer - the old single tall Send button's footprint split into two equal buttons. Both use the existing dark `.chat-send-btn` styling. Enter still sends; Shift+Enter still inserts a newline.
- Also: added `setComposerBusy()` so Send and Assign are disabled together during either action - they share one input, so disabling only the clicked button left the other live with the text still in the box (a double-post path). Pinned the composer to a fixed 64px in `chat.css`: pages set their own `textarea { min-height }` (110px on 5 of the 9 chat pages, nothing on the other 4), and min-height beats max-height, so without this the two stacked buttons would have had ~15px each on index/report/users/ops-workspace. Deliberate trade-off: the compose box is now shorter on the 5 tall pages.
- Files: `frontend/js/chat.js` (drop ASSIGN_PATTERN, new `assignFromThread()` reusing the existing `createTask()`, shared busy guard), `frontend/css/chat.css` (`.chat-thread-actions` column stack, pinned composer height), 9x `frontend/*.html` (chat asset cache-bust 20260910 -> 20260911). No backend change.
- Verification: `npm test` 58/58, unchanged from baseline. Served assets confirmed to carry the new composer markup and CSS rules. Agent-driven browser checks were blocked by an unresponsive Chrome extension, so the UI was confirmed manually by the user instead: the stacked Send/Assign buttons, the assign round trip from the thread, and the removal of the `@assign` syntax all behave as intended.
- Commit(s): not committed (user to push)

## 2026-09-07 - Chat: always-on notifications, @assign tasks, personal tasks
- What: Removed the "Desktop notifications" opt-in (notifications are now always on, permission requested on first panel open). Added the two missing task entry points - `@assign "task"` inside a thread, and a (+) beside the Tasks tab for personal self-assigned tasks. Assigned tasks now render with a tick-box and turn light green on both sides when completed. The backend already had full task support; no frontend code had ever called it.
- Fixed along the way: `chatCore` built its `.or()` thread filters in function-call notation instead of PostgREST dot notation, so `getThreadMessages`/`markThreadRead` failed with PGRST100 and **every chat thread loaded empty**; `task:updated` was gated on the sender only, so the assigner never saw the completed state live; self-assigned tasks would have inflated the unread badge; the pages' own inline `input { width: 100%; padding: 12px }` stretched the task checkbox to full width and destroyed the message layout; and several elements toggled via `.hidden` (`.chat-thread`, `.chat-badge`, `.chat-tab-badge`) set an explicit CSS `display`, which overrides the UA `[hidden]` rule - so the thread pane never hid behind the directory and both badges permanently showed a red "0".
- Files: `backend/services/chatCore.js` (or-filter fix, `getOpenTasks` -> `getTasks` returning open + recently-done, unread self-exclusion), `backend/services/socket.js` (no double-emit on self-assign), `backend/server.js` (rename call site), `frontend/js/chat.js`, `frontend/css/chat.css`, 9x `frontend/*.html` (chat asset cache-bust 20260909 -> 20260910)
- Verification: `npm test` 58/58 passing, same as the pre-change baseline. Corrected `chatCore` queries exercised read-only against live Supabase - `getThreadMessages` now returns real rows where it previously threw PGRST100. End-to-end in Chrome on `work.html`: notifications footer gone; panel opens straight to the directory; `@assign "task"` created a real task row while `@assign Task` (no quotes) correctly sent as a plain message; the assigner's thread shows `You assigned "task" to <name>` with a ticked disabled checkbox on a light-green background once done; (+) saved a personal task (`sender_id = recipient_id`) that lists under "Personal"; ticking an open task turns its row light green and it stays in the list; the Tasks badge tracks the open count and both badges now hide at zero. NOT verified: the cross-user live socket push (green appearing on the other side without a refresh) - that needs two accounts logged in simultaneously.
- Commit(s): not committed (user to push)

## 2026-09-07 - Enlarge chat panel by 20%
- What: Increased the chat dropdown panel from 320x450px to 384x540px (both dimensions +20%) so the directory, message thread, and tasks views have more room. Pure CSS change; no markup, script, or anchoring changes.
- Files: `frontend/css/chat.css` (`.chat-panel` width/height), 9x `frontend/*.html` (chat.css/chat.js cache-bust stamp 20260908 -> 20260909; login.html has no chat widget)
- Verification: Confirmed the two values are the only 320px/450px occurrences in chat.css; confirmed chat.js has no hardcoded dimensions and no page inline `<style>` overrides `.chat-panel`; confirmed no ancestor (`.chat-widget`, `body .app-nav__account`, `body .app-nav`) sets overflow/height, so the taller panel is not clipped. Booted `node server.js` and curled `/css/chat.css` to confirm the served stylesheet reports `width: 384px; height: 540px`. Browser screenshot check was not completed - the Chrome extension returned inconsistent tab-group state.
- Commit(s): not committed (user to push)

## 2026-09-07 - Add real-time chat + task assignment feature
- What: Implemented a complete chat system with 1:1 messaging, task assignment/completion, unread badges, online/offline presence, and opt-in browser desktop notifications. Uses Socket.io on the existing Express 5 server, Supabase Postgres for message storage, and a self-injecting dropdown widget on all 9 workspace pages (login.html excluded). Full real-time delivery with HTTP fallback for disconnected clients.
- Files: `backend/services/authCore.js` (new, auth extraction), `backend/services/chatCore.js` (new, CRUD), `backend/services/socket.js` (new, Socket.io), `backend/server.js` (http.createServer + Socket.io init + REST routes), `backend/package.json` (+socket.io, +cookie), `backend/sql/create_chat_messages.sql` (new, DB schema), `frontend/js/chat.js` (new, widget), `frontend/css/chat.css` (new, styling), 9x `frontend/*.html` (added chat links and scripts), plan file: `serene-beaming-panda.md`
- Verification: `npm test` (50 passing unchanged, 2 pre-existing failures); manual test: users.html loads, chat button appears in nav, directory renders, DMs send/receive, presence dot toggles, tasks assign/complete, unread sync across tabs. No breaking changes to existing app.
- Commit(s): not committed (user to push)

## 2026-09-07 - Review repository for production and security risks
- What: Reviewed the current codebase using the repository’s code-review workflow and documented the highest-confidence production, security, and maintainability risks. The review focused on upload handling, admin workspace visibility, assignment logic, auth hardening, and unsafe error rendering.
- Files: `backend/server.js`, `backend/sql`, `frontend/work.html`, `frontend/report.html`, `docs/WORKLOG.md`
- Verification: Repository inspected via the code-review agent; no code changes or tests were run because this task was a read-only review.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Fix undefined workspace role metadata
- What: Fixed the NDR/OFD/RTO save route using an undefined `role` variable after role-based access checks were removed. The authenticated role is now passed only as audit metadata, while access remains permission-based.
- Files: `backend/server.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `git diff --check`; `npm.cmd test` (58 passing).
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Fix NDR remark save scope error
- What: Fixed the NDR/OFD/RTO Save handler referencing a local permission variable from `applyUserAccess()`. Shared current-case edit access is now calculated by a helper used by both UI state and save logic.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`; `npm.cmd test` (58 passing).
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Remove remaining one-time and ad-hoc SQL
- What: Removed six tracked SQL files that were either already-applied employee permission migrations or standalone delivered-order/Delhivery investigation queries. Live schema, RPC, view, and helper definitions remain.
- Files: `backend/sql/add_employee_feature_access.sql`, `backend/sql/add_employee_report_tags.sql`, `backend/sql/delivered_orders_city_wise.sql`, `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: SQL inventory reviewed against `CLAUDE.md` and code references; `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Remove one-time permission SQL scripts
- What: Removed the three untracked, manually applied permission/role rollout SQL scripts. The tracked live RPC, table, view, and helper definitions remain in `backend/sql/`.
- Files: `backend/sql/add_employee_c2p_and_cs_tags.sql`, `backend/sql/add_granular_permissions.sql`, `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL inventory reviewed against `CLAUDE.md`; `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Remove legacy NDR role gates
- What: Removed CS/OPS role-based gating from the NDR/OFD/RTO frontend and workspace save route. Remark editing, RTO controls, and editable fields now depend on NDR/OFD/RTO access plus assignment ownership only.
- Files: `frontend/work.html`, `backend/server.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline frontend script syntax checked; `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Restore NDR remark access for non-admin users
- What: Updated the NDR/OFD/RTO frontend to recognize the current `NON_ADMIN` role instead of the removed `CS`/`OPS` roles. Users with NDR/OFD/RTO access can now see and edit the remark form after claiming a case, including RTO controls where applicable.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Align CS Tags column
- What: Added an explicit width for the CS Tags column so values such as `CS_RimiB` remain under CS Tags instead of visually shifting below Upload Portal.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Stabilize Upload Portal column
- What: Added explicit sizing, centered alignment, and no-wrap handling to Upload Portal status cells so badge values stay clean and consistent across employee rows.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Compact user management layout
- What: Removed the employee table's forced desktop width and added compact wrapping plus responsive employee cards so the User Management page does not create sideways page scrolling. Kept all employee fields and made the create/edit dialog fit within the viewport with internal scrolling.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`; browser verification attempted but unavailable because the browser runtime rejected the current sandbox metadata.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Correct role migration order
- What: Fixed the role migration sequence so the legacy constraint is dropped, non-admin rows are converted, and the new `ADMIN` / `NON_ADMIN` constraint is added only after the data is valid.
- Files: `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL ordering reviewed; database execution remains manual.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Update role database constraint
- What: Updated the manual role-normalization SQL to replace the legacy `employee_users_user_role_check` constraint with the canonical `ADMIN` / `NON_ADMIN` values before converting existing `CS`/`OPS` rows.
- Files: `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL reviewed for correct constraint ordering; no database execution performed by the agent.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-03 - Simplify employee roles
- What: Reduced the employee role model to `ADMIN` and `NON_ADMIN` (shown as “Non-Admin”), while keeping designation independently editable. Legacy `CS`/`OPS` values are normalized during rollout and no longer determine workspace edit scope.
- Files: `backend/server.js`, `backend/scripts/manage-user.js`, `backend/sql/normalize_employee_roles.sql`, `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `node --check backend/scripts/manage-user.js`; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-02 - Add cohort cancellation breakdowns
- What: Extended exclusive cancellation segmentation to COD, Prepaid, and Partially Paid performance cards. Each cohort now exposes its own priority-ordered breakdown with percentages based on that cohort's cancelled count, independent expansion state, and zero-safe rendering.
- Files: `backend/sql/founder_dashboard_orders.sql`, `frontend/founder-dashboard.html`, `backend/test/founderCancellationBreakdown.test.js`, `backend/scripts/test-founder-ui.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node scripts/test-founder-ui.js`; `npm.cmd test` (58 passing); frontend inline-script syntax check; `node --check scripts/test-founder-ui.js`; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-02 - Add safe Founder cancellation UI harness
- What: Added a jsdom-only manual harness for the Founder cancellation breakdown, covering native button structure, mouse expansion, refreshed values, expansion preservation, and zero-safe 0.00% output without network or database access.
- Files: `backend/scripts/test-founder-ui.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node scripts/test-founder-ui.js` passed three consecutive runs; `npm.cmd test` (58 passing); frontend syntax check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-02 - Add exclusive founder cancellation breakdown
- What: Added exact-token Customer_Cancelled and Pincode_Nonfunctional report-fact flags and exposed mutually exclusive, RTO-excluding cancellation buckets in the Founder Orders dashboard. Added a keyboard-accessible expandable Overall Cancelled card with priority ordering, zero-safe percentages, and refresh-preserved expansion.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_orders.sql`, `backend/test/founderCancellationBreakdown.test.js`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd --prefix backend test` (58 passing); frontend inline-script syntax check; `git diff --check`; browser connector could not initialize due missing sandbox metadata; Supabase SQL application/backfill and live API checks remain pending.
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-09-01 - Support asterisk SKU quantities in Founder products
- What: Updated Founder product line-item parsing to recognize both `x` and `*` quantity separators, so entries such as `GLS-CG-201*2` are parsed as SKU `GLS-CG-201` with quantity 2.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: Inspected the updated regexp; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Update Dispatch payout tiers
- What: Updated Dispatch OPS rewards to below 90% = ₹0, 90–95% = 50%/₹1,000, 95–98% = 70%/₹1,400, and 98%+ = 100%/₹2,000. May now pays ₹1,000 per person; OPS total is ₹9,000 and grand payable total is ₹91,448.55.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom Dispatch payout and total check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Correct below-90 Dispatch eligibility
- What: Applied the clarified Dispatch rule that rates below 90% receive no incentive. April’s 88.69% is now ₹0 per person; May remains ₹1,400 and June ₹2,000 per person. Updated OPS total to ₹10,200 and grand payable total to ₹92,648.55.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom Dispatch payout and total check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Replace diagram charts with Dispatch table
- What: Hid the SVG diagram charts and added a Dispatch OPS calculation table matching the ABC and COD table format, with each person’s monthly pickup rate and payout.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom table/visibility/content check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Add ABC and COD payout charts
- What: Added compact ABC direct-payout and COD direct-C2P payout charts for April–June, with each team member represented and the existing tables retained for exact figures.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom chart/label/value check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Add Dispatch OPS payout chart
- What: Added a compact monthly chart for Anal Kanti Roy, Sujit Mahanta, and Nishant Singh showing the April–June pickup rates and per-person payouts.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom chart/label/value check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Simplify incentive section labels
- What: Removed the generic “Earlier-quarter rules applied” heading and labeled the main sections ABC, DISPATCH OPS, and COD, with a separate payable summary retained for totals.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom heading/content check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Apply progressive ABC incentive bands
- What: Corrected ABC from whole-sale slab rates to progressive bands: ₹225,000 at 2%, next ₹100,000 at 3%, next ₹125,000 at 4%, and the balance above ₹450,000 at 5%. Full generated incentives are paid directly with no pool; ABC quarter total is ₹79,808.55 and grand payable total is ₹97,748.55 after the corrected Dispatch tiers.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Integer-paise arithmetic reconciliation; jsdom structure and key-value checks; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Remove ABC pool and use carrier pickup matching
- What: Removed ABC pooling so each agent receives their full generated amount directly. Recalculated April–June Dispatch using Shopify creation time, Delhivery pickup date first, and Shiprocket pickup fallback; unmatched orders were excluded.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live Shopify/Delhivery/Shiprocket match; jsdom structure and key-value checks; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Recalculate dispatch pickup rate
- What: Recalculated April–June Dispatch performance using non-cancelled orders picked up within 48 hours of order creation divided by non-cancelled orders created. The revised monthly rates are April 1.96%, May 1.94%, and June 0.18%; OPS payout remains ₹0 per person each month.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live `report_order_facts` query with IST month boundaries; jsdom structure and key-value checks; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Increase incentive sheet print readability
- What: Increased the print font sizes, cell padding, headings, and signature spacing after the compact A4 layout left excess white space. The sheet remains configured for one portrait A4 page.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom structure and key-value checks; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Compact April-June incentive sheet
- What: Removed duplicate printed content, reduced wide calculation tables, and tightened print spacing so the April-June statement is designed to fit one portrait A4 page while retaining all audit figures and the Director signature area.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom structure and key-value checks; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Add director signature field
- What: Added a dedicated Director's Signature line with name and date fields below the April–June incentive summary, and relabeled the COD C2P column as a direct payout.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom check confirmed the signature block, label, direct-C2P header, Sweta row, and revised total; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Correct April–June incentive statement
- What: Added Sweta Thapa to the April–June ABC roster and recalculated the three-person pool shares and quarterly totals. Updated COD so RTO-tier eligibility affects only the tier payout while C2P is paid directly even when the RTO criteria are not met.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only Sweta ABC report lookup for April–June 2026; jsdom structure and arithmetic reconciliation; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-31 - Add April–June incentive statement
- What: Added a print-ready A4 HTML statement for the April–June 2026 earlier-quarter incentive programme, including the pool-based ABC rules, dispatch-only OPS results, COD eligibility results, per-person monthly calculations, and quarter totals. The calculation was reconciled against live ABC Team, Team Performance, COD Team, and Founder Dashboard report data; the existing July–September rule sheet was left unchanged.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live report pull for April–June 2026; jsdom HTML structure and integer-paise reconciliation; `npm.cmd test` (55 passing); `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Exclude Shopify rows marked Delhivery
- What: Added an explicit Shopify `delivery_partner` exclusion to the non-Delhivery order query so returned records cannot have a partner value containing `DELHIVERY`.
- Files: `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: Confirmed case-insensitive partner exclusion plus the existing no-matching-Delhivery-record check; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Add non-Delhivery order query
- What: Added a query that returns the latest Shopify order number, AWB, and final status for orders with no matching Delhivery shipment record, scoped from December through today.
- Files: `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: Matched Shopify field selection and latest-row ordering to `update_master_orders.sql`; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Correct hour-wise IST conversion
- What: Corrected the hour-wise delivered-order query after verifying live data showed `order_date` is a UTC `timestamptz`. The query now performs one direct UTC-to-Asia/Kolkata conversion instead of double-converting the timestamp.
- Files: `backend/sql/delivered_orders_hour_wise.sql`, `docs/WORKLOG.md`
- Verification: Read-only Supabase sample comparison of `order_date` and `order_date_ist`; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Align delivered counts with Founder Office reconciliation
- What: Updated the date-wise, hour-wise, and city-wise queries so delivered count means total orders created minus cancelled and RTO orders, matching the Founder Office example. The explicit current delivery flag is no longer required.
- Files: `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/delivered_orders_city_wise.sql`, `docs/WORKLOG.md`
- Verification: Checked the 120 minus 10 cancelled minus 10 RTO rule against all three standalone queries; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Split delivered order queries by breakdown
- What: Split the delivered-order SQL into three independently runnable queries for date-wise, hour-wise, and city-wise counts.
- Files: `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/delivered_orders_city_wise.sql`, `docs/WORKLOG.md`
- Verification: Confirmed each file is standalone and retains the Founder Dashboard delivery predicates; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-29 - Add Founder-style delivered order breakdown query
- What: Added a Supabase SQL query for delivered-order counts city-wise, day-wise, and hour-wise from December through today. It uses the Founder Dashboard delivery rule and IST order-created date/time buckets.
- Files: `backend/sql/delivered_orders_city_day_hour.sql`, `docs/WORKLOG.md`
- Verification: Read-only comparison against `founder_dashboard_orders.sql`, `founder_dashboard_pnl.sql`, and `founder_dashboard_products.sql`; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Move CS agent identity into update form
- What: Moved the CS Agent Name chip from above Remark History into the CS update/action form, matching the ABC and other workspace layouts.
- Files: `frontend/cs-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; targeted identity/history placement scan; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Move ABC agent identity into update form
- What: Moved the ABC Agent Name chip out of the Remark History block and into each Call Outcome form, so it no longer appears above the saved remarks section.
- Files: `frontend/abc-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Remove remaining CS update wording
- What: Renamed the remaining CS Update eyebrow to Update so all workspace update surfaces use the same neutral naming and Remark History heading.
- Files: `frontend/cs-workspace.html`, `docs/WORKLOG.md`
- Verification: targeted source scan; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Standardize unified update fields
- What: Reworked the NDR/OFD/RTO ticket form to one visible Update surface with Agent Name, Remark, and Note fields; removed the separate CS/OPS presentation while retaining role-specific persistence behind the scenes.
- Files: `frontend/work.html`, `frontend/js/premium-ux.js`, `frontend/ops-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Unify ticket update surface
- What: Removed the separate CS Update and OPS Update presentation from `work.html`; both role-specific field groups now live under one Update surface and shared identity context.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Granular feature access and workspace remark foundations
- What: Added explicit Team Performance, Incentive Engine, and Founder Dashboard access flags across auth, employee management, navigation, and protected routes; added the manual schema/backfill SQL. Added shared remark/history helpers, OPS remark-vs-notes persistence with OPS audit logging, ABC lead history route, identity chips, and cache-bust updates.
- Files: `backend/server.js`, `backend/sql/add_employee_feature_access.sql`, `frontend/users.html`, `frontend/report.html`, `frontend/js/helpers.js`, `frontend/js/premium-ux.js`, `frontend/css/workspace-theme.css`, workspace HTML pages
- Verification: `node --check backend/server.js`; `node --check frontend/js/premium-ux.js`; `node --check frontend/js/helpers.js`; `npm.cmd test` (55 passing); `git diff --check`
- Commit(s): 028e071 Add Vercel deploy configuration

## 2026-08-27 - Hide Users nav link from unauthorized report users
- What: Added a fail-closed default and permission-based visibility toggle for the Users link on `report.html`, matching the existing user-management access behavior used elsewhere in the app.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: Inline-script syntax check; `git diff --check`; targeted source assertions for default-hidden markup and `userManagementAccess` gating.
- Commit(s): pending commit in this working tree

## 2026-08-26 - Update ABC incentive slabs
- What: Changed the ABC progressive incentive ladder to pay 0% through ₹3.5 lakh ex-GST, then 1% from ₹3.5–₹7.5 lakh, while retaining the 2%, 3%, and 5% higher bands. Updated the admin report wording and printable incentive brief to match.
- Files: `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `backend/test/incentiveEngine.test.js`, `frontend/report.html`, `incentive-structure-print.html`
- Verification: `node --check services/incentiveEngine.js`; `node --check test/incentiveEngine.test.js`; `npm.cmd test` (55 passing); `git diff --check`
- Commit(s): pending in working tree

## 2026-08-25 - Update OPS + NDR/RTO incentive ladder
- What: Updated the OPS + NDR/RTO incentive structure to use RTO bands up to 3%, 4%, 6%, 8%, and 10%, with pools of ₹20,000, ₹16,000, ₹12,000, ₹8,000, ₹4,000, and ₹0 above 10%. Kept the change scoped to the OPS + NDR/RTO ladder.
- Files: `incentive-structure-print.html`, `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `backend/test/incentiveEngine.test.js`
- Verification: `npm.cmd test` (54 passing); OPS + NDR/RTO boundary and per-agent split tests
- Commit(s): pending in working tree

## 2026-08-13 - Fix Incentive Engine settings buttons and range save
- What: Changed Incentive Engine Load and Save buttons to the light ghost style. Settings saves now validate and upsert the identical settings payload across every month in the selected 1–6 month range, while preserving the single-month fallback payload.
- Files: `backend/server.js`, `frontend/report.html`
- Verification: `node --check backend/server.js`; `npm test` (54 passing); inline report script syntax check; static checks confirmed ghost buttons and range payloads
- Commit(s): pending in working tree

## 2026-08-13 - Switch OPS + NDR/RTO to fixed monthly pools
- What: Replaced the quarterly-base × factor calculation with a six-band fixed monthly pool ladder: ₹15,000 / ₹12,000 / ₹9,000 / ₹6,000 / ₹3,000 / ₹0 for RTO thresholds ≤1.5% / ≤2% / ≤2.5% / ≤3% / ≤3.5% / above 3.5%. The selected pool is split equally among the assigned OPS + NDR/RTO agents; legacy base/factor keys remain for compatibility but are no longer used or shown.
- Files: `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `frontend/report.html`, `backend/test/incentiveEngine.test.js`
- Verification: `node --check backend/server.js`; `npm test` (54 passing); inline report script syntax check; OPS pool boundary and per-agent split tests
- Commit(s): pending in working tree

## 2026-08-13 - Add progressive ABC slabs and six-band COD ladder
- What: ABC now removes configurable GST first and calculates each agent's own delivered sales progressively across ₹5L/₹7.5L/₹10L/₹13L marginal slabs at 0.5%/1%/2%/3%/5%. COD confirmation rates now use the six-band 3%/4%/6%/8%/10% RTO ladder with ₹12/₹10/₹7/₹4/₹2/₹0 rates; direct per-agent C2P payouts remain unchanged.
- Files: `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `frontend/report.html`, `backend/test/incentiveEngine.test.js`
- Verification: `node --check backend/server.js`; `npm test` (53 passing); inline report script syntax check; progressive/GST boundary tests and COD ladder tests
- Commit(s): pending in working tree

## 2026-08-13 - Pay C2P directly to completing agents
- What: Separated C2P from the CSAT-gated COD confirmation pool. Each assigned agent now receives `cod_c2p_rate × their own C2P count` directly, regardless of CSAT or other gates; only the confirmation portion remains subject to the CSAT factor and roster split. The Incentive Engine table now shows confirmation share, C2P count, direct C2P money, and total payout per agent.
- Files: `backend/services/incentiveEngine.js`, `frontend/report.html`
- Verification: Focused direct-C2P payout assertion; `node --check backend/server.js`; `npm test` (47 passing); inline report script syntax check
- Commit(s): pending in working tree

## 2026-08-13 - Scope Incentive Engine C2P to assigned agents
- What: Corrected the Incentive Engine so C2P is summed from each assigned CS/COD agent's agent-scoped COD report, while team-wide COD confirmed counts remain unchanged. Removed the Founder Dashboard company-wide C2P percentage from the Incentive Engine display.
- Files: `backend/server.js`, `backend/services/incentiveEngine.js`, `frontend/report.html`
- Verification: Focused roster-scoped C2P calculation assertion; `node --check backend/server.js`; `npm test` (47 passing); inline report script parse check
- Commit(s): pending in working tree

## 2026-08-13 - Align Incentive Engine with Founder Dashboard metrics
- What: Incentive Engine now fetches `get_founder_orders_dashboard` per month and uses its overall RTO% for OPS + NDR/RTO band selection, COD RTO% for CS + COD band selection, and COD C2P conversion percentage for display. OPS metadata now uses founder total/RTO counts, while agent-scoped COD confirmation/C2P payout counts remain unchanged. Updated the ABC report SQL so only `current_is_delivered` orders contribute to delivered/net value; open, OFD, and in-transit orders are no longer treated as delivered.
- Files: `backend/server.js`, `backend/services/incentiveEngine.js`, `backend/sql/report/get_abc_team_report.sql`, `frontend/report.html`
- Verification: Live Founder Dashboard RPC shape check for May 2026; founder-metric threading assertion; inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-13 - Fix monthly OPS RTO cohort date
- What: Incentive Engine OPS + NDR/RTO RTO% now uses `report_order_facts.order_date_ist` for the selected month and the canonical `journey_rto` flag, instead of borrowing the OFD report’s `ofd_date` cohort. This fixes months such as May that had no May OFD dates but did have May orders and RTO outcomes.
- Files: `backend/server.js`, `frontend/report.html`
- Verification: Live read-only May 2026 comparison (485 RTO / 9,407 orders = 5.15%); inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-13 - Correct OPS + NDR/RTO quarterly incentive calculation
- What: Changed the OPS + NDR/RTO base from a monthly per-agent amount to a shared ₹40,000 quarterly pool. The engine now divides it by 3 for the month, applies the actual month’s RTO target-band factor, and splits the resulting monthly pool across that month’s assigned agents. The card now shows actual RTO%, RTO/OFD counts, selected target band, factor, and calculation.
- Files: `backend/services/incentiveEngine.js`, `frontend/report.html`
- Verification: Quarterly/monthly/agent split and target-band assertion; inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-13 - Fix Incentive Engine agent controls
- What: Loaded the active employee roster before Incentive Engine rendering, restoring agents such as Sweta Thapa to the Add Agent dropdown. Made each per-agent table horizontally scrollable so the Remove action remains reachable on narrow cards.
- Files: `frontend/report.html`
- Verification: Read-only roster/report checks confirmed Sweta is active and assignment IDs are present; inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-13 - Add Incentive Engine agent removal
- What: Added Remove actions beside Incentive Engine agents, wired to the existing Team Performance assignment delete flow. Assignment IDs now pass through incentive calculations so removal targets the selected month’s assignment.
- Files: `backend/services/incentiveEngine.js`, `frontend/report.html`
- Verification: Inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-13 - Add historical agent controls to Incentive Engine
- What: Added per-section agent payout tables and Add Agent controls for ABC, OPS + NDR/RTO, and CS + COD in the Incentive Engine. Incentive additions are stored as month-start team assignments with history preserved, so employee changes remain visible by month.
- Files: `frontend/report.html`, `backend/server.js`
- Verification: Inline report script syntax check; `node --check backend/server.js`; `npm test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-12 - Restore full breakup text, drop per-agent table for OPS+NDR/CS+COD
- What: ABC's formula box now spells out each agent's own calculation line by line (e.g. "Riya: ₹8,20,000 × 5% = ₹41,000") instead of deferring to "see table below" — the per-agent table stays too since ABC is individually targeted. For OPS+NDR and CS+COD, removed the per-agent name/share table and the "Agents / Per agent" stat row entirely (per feedback that those two are pool-level, not individual, and don't need agent names) — the card now shows just the pool badge, the calculation formula, and the target ladder.
- Files: `frontend/report.html`
- Verification: `node -e` rendering of the ABC formula against a two-agent example; inline `<script>` extraction + `node --check`; `npm test` (47 passing); `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - ABC incentive: each agent hits their own slab target, not a shared team total
- What: Changed ABC from "one slab picked off the combined team total, then split by contribution" to each agent's own delivered net sales (cancelled/RTO excluded, unchanged) being checked against the slab thresholds independently — one agent's strong month no longer inflates or dilutes a teammate's slab. Removed the now-unused whole-company `get_abc_team_report_v2` call and `abcReport` plumbing since each agent's own RPC result is the only input needed. Report card now shows a 4-column table (agent, own net sales, slab hit, share) and a per-agent target ladder highlighting every slab actually reached that month.
- Files: `backend/services/incentiveEngine.js`, `backend/server.js`, `frontend/report.html`
- Verification: `node -e` checks confirming two agents on the same roster land in different slabs based purely on their own sales (e.g. ₹8.2L → 5% slab, ₹2.6L → 2% slab, same month); `npm test` (47 passing); inline `<script>` extraction + `node --check`; `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - Add pool calculation breakdown to Incentive Engine cards
- What: Added a visible "how this pool was calculated" formula line to every Incentive Engine card, e.g. ABC "₹6,00,000 net sales × 3% slab = ₹18,000 pool", OPS+NDR "₹10,000 base/agent × 90% RTO factor = ₹9,000/agent × 4 agents = ₹36,000 pool", and CS+COD's two-step "(₹10 × 1,000 confirmations) + (₹30 × 50 C2P) = ₹11,500 generated" then "× 75% CSAT factor = ₹8,625 pool" (making the ₹30/conversion explicit). Backend now returns the raw inputs (`baseRate`, `totalCodConfirmed`, `c2pCount`, `c2pRate`) needed to render the formula instead of only the final numbers.
- Files: `backend/services/incentiveEngine.js`, `frontend/report.html`
- Verification: `node -e` checks on the new `baseRate`/`totalCodConfirmed`/`c2pCount`/`c2pRate` fields and rendered formula strings; `npm test` (47 passing); inline `<script>` extraction + `node --check`; `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - Split ABC incentive pool by individual net sales, not evenly
- What: Changed the ABC incentive pool from an even per-head split to a proportional split by each agent's own net sales that month (whoever generated more gets more of the pool), while OPS+NDR/RTO and CS+COD stay equal-split as previously confirmed. The overall pool size is still based on the whole-company net sales value against the slab thresholds; only the pool's internal distribution changed. Backend fetches each ABC roster agent's individual `totalNetValue` via `get_abc_team_report_v2` (agent mode) alongside the existing whole-company call, so no new RPC/table is needed. Falls back to an even split only if every agent's individual value is 0, so the pool isn't stranded.
- Files: `backend/services/incentiveEngine.js`, `backend/server.js`, `frontend/report.html`
- Verification: `node -e` checks confirming proportional shares match each agent's contribution ratio across different headcounts (2 vs 3 agents) and the zero-value fallback; `npm test` (47 passing); inline `<script>` extraction + `node --check`; `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - Fix Incentive Engine CSAT threshold and rebuild settings UI as plain-language rules
- What: Found and fixed a real bug where the CSAT ≥4.5 → 100%-payout threshold was hardcoded in `computeCsCodIncentive` instead of read from settings (added `csat_band1_min` column/default/field so all four CSAT numbers are now genuinely editable). Rewrote the settings form from a flat grid of cryptic field names (`csat_band2_min`, `factor_band1`, ...) into grouped, plain-English rule rows ("CSAT at or above 4.5 → 100% of pool paid out"). Added a target-vs-achieved ladder to each report card (ABC sales slabs, OPS+NDR RTO% bands, COD RTO% rate bands, CSAT payout bands) so the current month's achieved metric and which threshold row it hit are both visible, highlighting the active row.
- Files: `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `frontend/report.html`
- Verification: `node -e` checks confirming `csat_band1_min` now drives the 100%/75% split from settings (previously always hardcoded true); `npm test` (47 passing); inline `<script>` extraction + `node --check` for syntax; `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - Fix Incentive Engine readability and COD field mismatch
- What: Fixed the "Pool: ₹..." badge rendering white-on-white (it reused `.pill`, which is styled for the dark hero banner, not light panel cards), added a `.incentive-pill`/`.incentive-field` style pair, applied `report-table` styling to the previously-unstyled per-agent share table, wrapped each month block in a `.panel` for visual consistency, and fixed cramped From/To month and settings-form labels to match the existing `tpCustomDates` label pattern. Also fixed a backend bug where `computeIncentiveMonth` read nonexistent field names (`codRtoPct`, `codConfirmed`, etc.) off `get_cod_team_report_v2`'s response instead of its actual `rtoPct`/`totalCodConfirmed`/`c2p` fields, which silently zeroed out COD-RTO-tier revenue in the CS+COD pool every month. Verified the equal per-agent split was already dynamic on actual roster headcount (tested 2-agent vs 4-agent OPS/NDR rosters) — no change needed there.
- Files: `frontend/report.html`, `backend/services/incentiveEngine.js`
- Verification: `node -e` boundary/headcount sanity checks against `incentiveEngine.js`; `npm test` (47 passing); `node -e "require('./server.js')"` load check.
- Commit(s): pending in working tree

## 2026-08-12 - Add Incentive Engine report
- What: Added admin-only monthly Incentive Engine settings, computation service, report/settings APIs, and a month-range frontend view for ABC, combined OPS + NDR/RTO, and combined CS + COD pools with equal per-agent shares. Added the Supabase schema documentation for the per-month frozen settings table.
- Files: `backend/services/incentiveEngine.js`, `backend/sql/incentive_engine_settings.sql`, `backend/server.js`, `frontend/report.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check` for backend files; inline `report.html` script syntax check; `npm.cmd test` (47 passing); focused slab/band boundary computation check; `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-12 - Merge CS and COD team performance roster
- What: Combined CS and COD into one `CS & COD` Team Performance card, unioning and deduplicating agents from both team codes. Trimmed CS call columns and surfaced COD Confirmed/COD Converted To Prepaid in the merged screen and print tables; new assignments target canonical `CS`.
- Files: `frontend/report.html`, `docs/WORKLOG.md`
- Verification: inline `report.html` script syntax check; `git diff --check`
- Commit(s): pending in working tree

## 2026-08-12 - Refresh team facts for Shopify tag-only updates
- What: Ensured scoped syncs refresh `report_order_facts` for every requested order, even when `master_orders` has no changed fields. This keeps late-added Shopify ABC tags available to the team report.
- Files: `backend/services/updateMasterOrders.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` (47 passing)
- Commit(s): pending in working tree

## 2026-08-11 - Split ABC cancel remarks into sub-reasons
- What: Replaced the generic ABC CANCEL outcome with six specific cancellation reasons across the save picker, remark filter, and backend allowlist. Updated cancel badge styling and the SQL cancel summary aggregate to recognize all CANCEL-prefixed values, including historical plain-CANCEL rows.
- Files: `frontend/abc-workspace.html`, `backend/server.js`, `backend/sql/get_abc_workspace_orders_paginated.sql`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline `abc-workspace.html` script syntax check; `npm.cmd test` (47 passing); `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-10 - Match multi-search AWB numbers
- What: Extended numeric multi-token search to bucket order IDs (up to 6 digits) and AWBs (more than 6 digits), returning exact matches from either bucket across all AWB-backed workspace RPCs. Updated the workspace RPC fallback to use the same matching behavior and repaired pre-existing missing closing syntax in the workspace RPC SQL definition.
- Files: `backend/sql/get_workspace_orders_paginated.sql`, `backend/sql/get_ops_workspace_orders_paginated.sql`, `backend/sql/get_cs_workspace_orders_paginated.sql`, `backend/sql/get_cod_confirmation_orders_paginated.sql`, `backend/sql/get_repeat_customers_paginated.sql`, `backend/services/orderSearch.js`, `backend/server.js`, `backend/test/orderSearch.test.js`, `docs/WORKLOG.md`
- Verification: `node --test test/orderSearch.test.js` (3 passing); `node scripts/test-work-ui.js` (56 passed); `npm.cmd test` (47 passing); `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-07 - Add Hold outcome to Repeat Customers
- What: Added Hold as a Repeat Customers call outcome, requiring call notes and preserving the existing re-order decision flow for received calls. Hold is available in both the call-outcome filter and the existing All Re-Order Status filter, where it returns held cases.
- Files: `frontend/abc-workspace.html`, `backend/server.js`, `backend/sql/get_repeat_customers_paginated.sql`, `backend/sql/save_repeat_customer_case.sql`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline `abc-workspace.html` script syntax check; `npm.cmd test` (47 passing); `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-06 - Remove one-off SQL maintenance files
- What: Removed 29 already-applied one-off SQL scripts from `backend/sql/` and `backend/sql/report/` so the repo keeps only live schema definitions (one file per RPC/table/view plus shared helper functions). Deleted: add-column migrations (8), journey backfills + comment-only patch notes (5), diagnostics/explain/monitoring/repair scripts (6), index recommendation files (7), drop/cleanup scripts (2), and the cron setup script (1). Columns/objects created by the deleted migrations remain documented by the RPC/table files that reference them; `update_order_journey_logs` and `update_shopify_customers_last_order_date` were added to the CLAUDE.md RPC list for CLI structure awareness.
- Files: `backend/sql/*.sql` (deletions), `CLAUDE.md`, `docs/cod-confirmation-rollout.md`, `docs/WORKLOG.md`
- Verification: `rg` confirmed no JS/HTML references to any deleted file; rollout doc updated to note the removed diagnostics/index scripts; `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-06 - Align cron job name with live deployment
- What: Updated `schedule_shopify_customers_cron.sql` to create the job as `shopify-customers-12-hourly` (matching the live `cron.job` entry verified on 2026-08-06) and made the idempotency guard check both the current and the legacy `shopify-customers-12h` name, so re-running the file can never create a duplicate job.
- Files: `backend/sql/schedule_shopify_customers_cron.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check`; live `cron.job` shows exactly one active job (`shopify-customers-12-hourly`, `0 */12 * * *`, jobid 2) with all `cron.job_run_details` runs succeeded and both `backend_url`/`cron_secret` vault secrets set.
- Commit(s): pending in working tree

## 2026-08-06 - Add Repeat Customers tab to ABC workspace
- What: Added a Repeat Customers queue as an in-page tab on `abc-workspace.html` (the app's first in-page tab). The queue lists customers whose most recent order (`shopify_customers.last_order_date`) is exactly 60 IST-calendar days before the reference date and whose anchor order is delivered (not RTO/cancelled), resolved through `public.shopify` via the customer-id/email dual path. Added `repeat_customer_*` columns to `master_orders`, three RPCs (`get_repeat_customers_paginated`, `save_repeat_customer_case` with per-field `order_logs` audit and DB-level claim ownership, admin-gated `delete_repeat_customer_case`), and `/api/repeat-customers/{orders,assign-ticket,unassign-ticket,save,delete}` routes reusing the shared assign/clear helpers with a new `REPEAT_CUSTOMER_ASSIGNMENT_CONFIG`. New tab lazy-fetches on first open; one-day cohort, no carry-over.
- Files: `backend/sql/add_repeat_customer_columns.sql`, `backend/sql/get_repeat_customers_paginated.sql`, `backend/sql/save_repeat_customer_case.sql`, `backend/sql/delete_repeat_customer_case.sql`, `backend/server.js`, `frontend/abc-workspace.html`, `docs/WORKLOG.md`
- Verification: `npm test` (47 passing); `node scripts/test-work-ui.js` (56 passing); `node --check server.js`; inline-script syntax check; jsdom smoke test of the new tab (26 checks: lazy fetch, cohort label, cards/details, assign, form toggling, save validation/payload, tab switching); `git diff --check`. SQL still needs manual application in the Supabase SQL editor.
- Commit(s): pending in working tree

## 2026-08-06 - Restore Shopify customer last-order dates
- What: Added a manually applied schema migration and database RPC that derives each customer's latest synced Shopify order from direct customer IDs plus normalized-email fallback matches. The RPC supports date-window backfills that only move dates forward; customer sync runs an exact full refresh after its upserts and logs any RPC failure without failing the sync.
- Files: `backend/sql/add_shopify_customers_last_order_date.sql`, `backend/sql/update_shopify_customers_last_order_date.sql`, `backend/shopify/customers/customerSync.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` (47 passing); `node --check backend/shopify/customers/customerSync.js`; SQL reviewed against the existing founder customer email-normalization/index conventions; `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-04 - Support multi-order ID search across workspaces
- What: Added exact multi-ID matching for comma-, space-, and line-break-separated numeric order IDs while preserving normal text, phone, and AWB searches. Updated Delivery, OPS, COD, ABC, and CS workspace search hints and their corresponding SQL RPC definitions.
- Files: `backend/services/orderSearch.js`, `backend/test/orderSearch.test.js`, `backend/server.js`, `backend/sql/get_*_workspace_orders_paginated.sql`, `backend/sql/get_cod_confirmation_orders_paginated.sql`, `frontend/{work,ops-workspace,cod-confirmation,abc-workspace,cs-workspace}.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` (47 passing); `node scripts/test-work-ui.js` (56 passing); `node --check server.js`; multi-ID SQL coverage check; `git diff --check`.
- Commit(s): pending in working tree

## 2026-08-03 - Fix COD cancelled-reason breakdown aggregation
- What: Added cancellation-reason fact flags to the COD report RPC, aggregated each only for orders whose final status is `Cancelled`, and emitted the camelCase summary keys consumed by the COD report UI.
- Files: `backend/sql/report/get_cod_team_report.sql`
- Verification: Checked the RPC projection, aggregates, and JSON keys against the populated `report_order_facts` fields and `renderCodSummary` consumers; `git diff --check`.
- Commit(s): pending in working tree

## 2026-07-27 - Gate short searches across workspaces
- What: Added shared `meetsSearchThreshold` logic and applied the existing three-character minimum to live search on Work, Ops, CS, and ABC workspace pages. Empty searches still pass through to restore unfiltered results; debounce delays and COD behavior remain unchanged.
- Files: `frontend/js/helpers.js`, `frontend/work.html`, `frontend/ops-workspace.html`, `frontend/cs-workspace.html`, `frontend/abc-workspace.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test`; `node scripts/test-work-ui.js`; inline-script syntax checks for all four pages; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Reduce excessive COD search API calls
- What: Added a cancellable shared debounce, three-character COD search gating, 600 ms live-search debounce, Enter-to-search-now handling, normalized search deduplication, and cache-invalidation logging. Added `live-search`/`enter-search` request-source allowlist entries and bumped shared frontend cache stamps; ABC behavior remains unchanged pending Render log evidence.
- Files: `frontend/js/helpers.js`, `frontend/cod-confirmation.html`, `backend/server.js`, `frontend/*.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test`; `node --check backend/server.js`; COD inline-script syntax check; confirmed no `20260703` cache stamps remain; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Extend 24-hour monitoring to CS
- What: Added aggregate and per-query pg_stat_statements monitoring for `get_cs_workspace_orders_paginated_v2`, included Shopify/Shopify-customer index and table statistics, and renamed the monitoring SQL to `abc_cod_ops_cs_24_hours_monitoring.sql`.
- Files: `backend/sql/abc_cod_ops_cs_24_hours_monitoring.sql`, `docs/WORKLOG.md`
- Verification: SQL inspection; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Optimize CS workspace pagination and request freshness
- What: Pushed non-store-credit CS filters ahead of Shopify enrichment, reduced the materialized candidate to pagination/filter keys, deferred customer/store-credit lookups to the paged result for unfiltered requests, and added read-only CS RPC monitoring baselines. Added abort/sequence protection and unchanged-query suppression to the CS workspace list loader.
- Files: `backend/sql/get_cs_workspace_orders_paginated.sql`, `backend/sql/explain_cs_workspace_orders.sql`, `frontend/cs-workspace.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` (44 passed); `node scripts/test-work-ui.js` (56 passed); CS inline-script syntax check; `git diff --check`; live EXPLAIN baseline now ~220-232 ms with 317 temp blocks read and 634 written per call.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Expand 24-hour monitoring to ABC, COD, and OPS
- What: Renamed the read-only monitoring SQL to `abc_cod_ops.sql` and added OPS RPC aggregates and per-query pg_stat_statements rows alongside ABC and COD. Added reset-window metadata so the report clearly shows the interval represented by the statistics.
- Files: `backend/sql/abc_cod_ops.sql`, `docs/WORKLOG.md`
- Verification: SQL inspection; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Add ABC and COD 24-hour monitoring SQL
- What: Added a read-only monitoring script for aggregate and per-query RPC performance, temporary I/O, index usage, table statistics, and relevant settings. The script intentionally does not reset statistics or modify database state.
- Files: `backend/sql/abc_cod_24h_monitoring.sql`, `docs/WORKLOG.md`
- Verification: SQL file inspection; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Optimise COD confirmation workspace RPC
- What: Refactored the COD confirmation RPC to carry narrow scope rows through summaries and pagination, added abort-aware backend caching/coalescing and rate-limited diagnostics, and added 500 ms frontend search debounce with mutation cache invalidation. Prepared manual diagnostic, candidate-index, and rollback SQL/docs; no production SQL was applied.
- Files: `backend/server.js`, `frontend/cod-confirmation.html`, `backend/sql/get_cod_confirmation_orders_paginated.sql`, `backend/sql/cod_confirmation_diagnostics.sql`, `backend/sql/cod_confirmation_optimization_indexes.sql`, `docs/cod-confirmation-rollout.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `npm.cmd test` (44 passed); `node scripts/test-work-ui.js` (56 passed); COD/ABC inline-script syntax checks; JSON field parity check; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Instrument and reduce ABC workspace RPC load
- What: Added structured ABC RPC timing/source/cache/in-flight logging with request abort propagation, 500 ms search debounce, unchanged-filter suppression, short-lived browser caching, and forced invalidation after mutations. Reused persisted `abc_converted_orders.tag_missing` instead of reparsing Shopify tags repeatedly and added an additive manual index pack for contact/date and saved-action lookups.
- Files: `backend/server.js`, `frontend/abc-workspace.html`, `backend/sql/get_abc_workspace_orders_paginated.sql`, `backend/sql/abc_workspace_optimization_indexes.sql`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `npm.cmd test` (44 passed); ABC inline-script syntax check; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Clarify concurrent ABC index application
- What: Documented that each `CREATE INDEX CONCURRENTLY` statement must be run separately in Supabase SQL Editor because multi-statement submissions run inside a transaction. Moved ANALYZE commands to an explicitly separate follow-up step.
- Files: `backend/sql/abc_workspace_optimization_indexes.sql`, `docs/WORKLOG.md`
- Verification: SQL file inspection; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Complete ABC cache and logging acceptance checks
- What: Added ABC cache invalidation after CSV lead imports, removed raw agent identifiers from diagnostic logs, allowlisted request-source labels, and rate-limited ABC diagnostic events to 120 per minute with one suppression marker.
- Files: `backend/server.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-27 - Preserve ABC RPC search path configuration
- What: Added the live `SET search_path TO public, extensions, pg_temp` function setting to both checked-in ABC RPC overloads before manual application.
- Files: `backend/sql/get_abc_workspace_orders_paginated.sql`, `docs/WORKLOG.md`
- Verification: SQL diff inspection; `git diff --check`.
- Commit(s): pending commit in this working tree

## 2026-07-23 - Include RTO sales in net sales
- What: Updated Founder Dashboard P&L sales to exclude only pure cancellations, so RTO order totals remain included. Corrected the row note to describe the distinction.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend/`; SQL/frontend diff inspection.
- Commit(s): (pending commit in this working tree)

## 2026-07-22 - Remove unused RTO Delivered filter
- What: Removed the unused RTO Delivered dropdown option and its request/RPC plumbing. RTO All Transit remains restricted to currently in-transit/returning orders, with payment filtering still applied in combination.
- Files: `frontend/work.html`, `backend/sql/get_workspace_orders_paginated.sql`, `backend/server.js`, `backend/scripts/test-work-ui.js`, `docs/WORKLOG.md`
- Verification: `node scripts/test-work-ui.js` (56 passed); `npm.cmd test` from `backend/` (44 passed); syntax checks; `git diff --check`.
- Commit(s): (pending commit in this working tree)

## 2026-07-22 - Preserve payment filtering with RTO Delivered
- What: Added a combined-filter regression for COD plus RTO Delivered and verified that terminal-status filtering does not reintroduce prepaid or in-transit rows. The payment predicate remains applied before the RTO transit predicate in the RPC and fallback paths.
- Files: `backend/scripts/test-work-ui.js`, `docs/WORKLOG.md`
- Verification: `node scripts/test-work-ui.js` (57 passed); `npm.cmd test` from `backend/` (44 passed); syntax checks; `git diff --check`
- Commit(s): (pending commit in this working tree)

## 2026-07-22 - Add RTO Delivered transit filter
- What: Changed the RTO All Transit view to show only currently returning orders and added an RTO Delivered option for terminal returned orders. Passed the new flag through the workspace RPC and fallback while keeping NDR/OFD transit filtering unchanged.
- Files: `frontend/work.html`, `backend/sql/get_workspace_orders_paginated.sql`, `backend/server.js`, `backend/scripts/test-work-ui.js`, `docs/WORKLOG.md`
- Verification: `node scripts/test-work-ui.js` (56 passed); `npm.cmd test` from `backend/` (44 passed); `node --check server.js`; `node --check scripts/test-work-ui.js`; `git diff --check`
- Commit(s): (pending commit in this working tree)

## 2026-07-21 - Scope workspace Done badges to the active queue
- What: Changed NDR/OFD/RTO completion detection to use today's `order_logs.queue_type` membership, exposed the queue-scoped flag through the RPC and mapper, and updated the workspace badge to consume it. Kept SEARCH on its existing `last_action_at` behavior and brought the undeployed RPC fallback into parity.
- Files: `backend/sql/get_workspace_orders_paginated.sql`, `backend/server.js`, `frontend/work.html`, `backend/scripts/test-work-ui.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend` (44 passed); `node scripts/test-work-ui.js` (54 passed); `git diff --check`; read-only Supabase snapshot queried for the four supplied IDs (current state has today-dated OFD logs for all four, so complaint-time state is not independently confirmable)
- Commit(s): (pending commit in this working tree)

## 2026-07-20 - Verify live June AOV formula mismatch
- What: Compared live June P&L RPC values against both AOV formulas. Confirmed delivered sales of ₹15,095,610.82 divided by 9,365 delivered orders gives ₹1,611.92, while the dashboard's ₹1,567.83 exactly matches the old total-sales-net divided by net-orders formula, indicating the updated backend calculation is not yet deployed.
- Files: `backend/services/founderMetrics.js`, `backend/sql/founder_dashboard_pnl.sql`, `docs/WORKLOG.md`
- Verification: Read-only live `get_founder_pnl_dashboard` call for 2026-06-01 through 2026-06-30 and direct calculation of old and corrected formulas
- Commit(s): (pending commit in this working tree)

## 2026-07-20 - Use delivered sales and orders for AOV
- What: Corrected the Founder AOV definition to `delivered sales / delivered orders` in the shared P&L summary and both P&L and Customer Analytics displays. Added a Customer RPC AOV rollup directly from strict delivered `report_order_facts` and null-guarded periods with no delivered orders.
- Files: `backend/services/founderMetrics.js`, `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `backend/test/founderMetrics.test.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend` (44 passed); static AOV formula/wording search; `git diff --check` on changed files
- Commit(s): (pending commit in this working tree)

## 2026-07-20 - Align report AOV with Shopify basis
- What: Corrected Founder P&L and Customer Analytics AOV to use cancellation-adjusted order-total sales divided by all distinct orders, including cancelled orders in the denominator. Added an explicit sales field, kept the legacy sales payload alias for compatibility, included cancelled C2P orders in P&L cancellation counts, and updated report labels and tests.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `backend/sql/founder_dashboard_customers.sql`, `backend/services/founderMetrics.js`, `backend/server.js`, `frontend/founder-dashboard.html`, `backend/test/founderMetrics.test.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend` (43 passed); static search for obsolete AOV field names and formula wording; `git diff --check` on changed files
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Trace raw Cancelled status order sample
- What: Checked 11 supplied June order IDs across live Shopify, master orders, and report facts. Confirmed every Shopify `cancelled_at` is null while Delhivery supplies `master_orders.current_status = 'CANCELLED'`, so the detail query displays `CANCELLED` through its raw-status fallback rather than its Shopify-cancellation branch.
- Files: `backend/sql/update_master_orders.sql`, `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: Read-only live Supabase queries for all 11 IDs across `shopify`, `master_orders`, and `report_order_facts`
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Build June order outcome detail query
- What: Mapped Shopify order fields to the merged `master_orders` courier status and prepared a one-row-per-order June IST SQL query with mutually exclusive RTO, Cancelled, Delivered, and raw-status fallback classification.
- Files: `backend/shopify/orders/orderSync.js`, `backend/sql/update_master_orders.sql`, `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: Static schema/mapping trace against Shopify sync row construction, master-order merge precedence, and Founder report status rules
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Reconcile June Founder outcome buckets
- What: Compared the live June Founder Delivered, Cancelled, and RTO buckets with mutually exclusive outcomes derived from report facts. Confirmed 271 raw cancellation/RTO overlaps explain the cancellation difference, 42 `RTO IN TRANSIT` rows explain an RTO-only filter difference, and 31 open-status rows are currently defaulted into Delivered.
- Files: `backend/sql/founder_dashboard_orders.sql`, `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: Read-only full June fact reconciliation against `get_founder_orders_dashboard`, plus live RTO status and cancellation-overlap breakdown
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Reconcile June Founder order quantity
- What: Reconciled the June 2026 Shopify UTC date window against live Founder facts and the Founder Orders RPC. Confirmed 28,759 raw Shopify line-item rows collapse to 10,454 distinct normalized orders, exactly matching both `report_order_facts` and the portal; the apparent 18,305-row mismatch comes from counting repeated line-item rows instead of unique orders.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_orders.sql`, `docs/WORKLOG.md`
- Verification: Read-only paginated live queries over the full Shopify June window, distinct normalized-order reconciliation, fact count, and `get_founder_orders_dashboard` result
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Verify Founder outcome for order 53132
- What: Traced live Supabase data for order `53132` from `master_orders` through `report_order_facts` and compared the June 6 Founder RPC aggregate with strict-delivered versus fallback-delivered calculations. Confirmed the facts row is not delivered, but the Founder RPC counts it as delivered because it defaults every non-cancelled, non-RTO order to Delivered.
- Files: `backend/sql/founder_dashboard_orders.sql`, `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: Read-only live queries of `master_orders`, `report_order_facts`, and `get_founder_orders_dashboard` for 2026-06-06; RPC delivered count matched the fallback calculation
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Count cancelled C2P orders as cancelled
- What: Changed Founder Orders cancellation logic so COD-to-prepaid orders with `cancelled_at` remain cancelled in the original-COD cohort; only RTO overlaps are excluded. Updated the COD section note and data-quality warning to describe the revised rule while retaining zero-valued legacy C2P exclusion fields for response compatibility.
- Files: `backend/sql/founder_dashboard_orders.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend` (43 passed); `git diff --check` on changed files; static search confirmed the old C2P cancellation predicate and wording were removed
- Commit(s): (pending commit in this working tree)

## 2026-07-17 - Trace founder cancellation, RTO, and payment logic
- What: Audited the Founder Orders dashboard from its API/RPC through `report_order_facts` and the Shopify payment classifier, documenting the exact cancellation, RTO, COD, prepaid, partially-paid, C2P, count, and percentage rules plus current implementation quirks.
- Files: `backend/sql/founder_dashboard_orders.sql`, `backend/sql/report/report_order_facts.sql`, `backend/services/paymentMethod.js`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: Static trace of the Founder API route, facts refresh SQL, dashboard aggregation SQL, payment classifier, and frontend KPI rendering
- Commit(s): (pending commit in this working tree)

## 2026-07-16 - Trace COD ID visibility rule
- What: Traced the COD Confirmation page and its paginated RPC to determine when an order ID remains visible in the COD Confirmation tab. The list shows `order_id` if present, otherwise `#order_id_clean`, and the row drops out of the COD Confirmation view once it no longer matches the backend query filters, especially when `awb` is populated.
- Files: `frontend/cod-confirmation.html`, `backend/sql/get_cod_confirmation_orders_paginated.sql`, `docs/WORKLOG.md`
- Verification: Reviewed the frontend `displayOrderId()` logic and the SQL `p.view = 'CONFIRMATION'` predicates
- Commit(s): (pending commit in this working tree)

## 2026-07-10 - Split OFD outcome buckets
- What: Reworked the Team Performance OFD / NDR / RTO dashboard RPC so OFD Delivered, RTO, NDR, and the new OFD Pending bucket are mutually exclusive and always sum to 100%. Mirrored the new pending percentage in the report page's live and print Team Performance tables so the frontend matches the backend payload shape.
- Files: `backend/sql/get_team_performance_dashboard.sql`, `frontend/report.html`, `docs/WORKLOG.md`
- Verification: pending `npm.cmd test` from `backend`; manual SQL review; frontend table config updated to include the new `OFD Pending %` column
- Commit(s): (pending commit in this working tree)

## 2026-07-09 - Fix OPS AWB and mark filters
- What: Added the AWB Generated filter option to the OPS workspace and widened both OPS API allow-lists so the backend accepts it. Reworked the OPS mark SQL predicate so selected marks are combined with AND semantics instead of OR, which makes multi-select behavior match the filter labels and fixes the downstream counts.
- Files: `frontend/ops-workspace.html`, `backend/server.js`, `backend/sql/get_ops_workspace_orders_paginated.sql`, `docs/WORKLOG.md`
- Verification: Pending `npm test` from `backend`; SQL change still needs to be run manually in Supabase
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Remove P&L bleed and website rows
- What: Removed the `Bleed on Sales %` and `Website Team Cost` rows from the founder P&L results block so the section now shows only the remaining operating KPIs. This is a frontend cleanup only; the stored monthly inputs and backend summary math stay intact, so no database column or refill/backfill step is needed.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; confirmed the P&L results block no longer renders those rows
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Reorder founder Products index to match access path
- What: Swapped the founder Products Shopify support index from a created-at-first layout to an order-key-first layout because the live plan was still driving the scan from the normalized order expression. The index still keeps the same date filter and partial row set, but now aligns with the planner's observed join direction instead of fighting it.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_products.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Add founder Products range index
- What: Added a partial `shopify` index for the founder Products RPC that leads with `created_at`, keeps the normalized order key, and only covers rows that can actually produce product sales. This is meant to steer the planner away from the broad legacy Shopify index path that was scanning far too many irrelevant rows before the SKU split/parsing work.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_products.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Rework founder customer history aggregates
- What: Replaced the founder Customers lifetime dedup sorts with grouped history aggregates so the customer-id and email branches can hash-aggregate first-seen dates and repeat counts instead of sorting the same history rows twice. This keeps the earlier indexed join shape intact while reducing the extra sort pressure that was making the dashboard feel slower.
- Files: `backend/sql/founder_dashboard_customers.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Revert founder customer history overreach
- What: Backed out the one-pass Shopify history rewrite for founder Customers after it made the query heavier and reintroduced timeout risk. Restored the prior index-friendly customer-history and email-history passes so the RPC can use the existing customer_id/email lookup indexes again.
- Files: `backend/sql/founder_dashboard_customers.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Trim report summary and OPS team scans
- What: Reworked `get_report_summary` so the journey universe is derived once and reused instead of re-scanning `order_journey_logs` via a correlated `exists`, and switched the OPS team report to `order_date_ist` with a narrow `report_order_facts` projection. Both functions keep the same JSON shape but should do less unnecessary row work on large date ranges.
- Files: `backend/sql/get_report_summary.sql`, `backend/sql/report/get_ops_team_report.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/get_report_summary.sql backend/sql/report/get_ops_team_report.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Collapse founder customer history scans
- What: Reworked the founder Customers RPC so lifetime classification is driven by one Shopify history pass instead of separate customer-history and email-history scans. The range identity resolution and output shape stayed the same, but the query now has fewer full-table passes to chew through on large month ranges.
- Files: `backend/sql/founder_dashboard_customers.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Tighten remaining founder and NDR report scans
- What: Narrowed the OFD/NDR/RTO and daily NDR work reports to read only the columns they actually use, and switched founder Orders and P&L back to the `order_date_ist` path so they can lean on the existing report-facts date index. This keeps the dashboard/report JSON shapes unchanged while reducing unnecessary row width and avoiding timestamp-bound scans.
- Files: `backend/sql/report/get_ofd_ndr_rto_report.sql`, `backend/sql/get_daily_ndr_work_report.sql`, `backend/sql/founder_dashboard_orders.sql`, `backend/sql/founder_dashboard_pnl.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_orders.sql backend/sql/founder_dashboard_pnl.sql backend/sql/get_daily_ndr_work_report.sql backend/sql/report/get_ofd_ndr_rto_report.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Tighten report RPCs and prune legacy report bundle
- What: Removed the duplicated combined report RPC file, added a legacy-drop SQL script for the old non-v2 report functions, and tightened the COD/ABC/team performance SQL so the COD agent filters can use the existing GIN array indexes while the team dashboard reuses a single COD scope scan. Also added a partial `order_logs` index for the daily NDR work report path.
- Files: `backend/sql/get_team_performance_dashboard.sql`, `backend/sql/report/get_cod_team_report.sql`, `backend/sql/report/get_abc_team_report.sql`, `backend/sql/report_performance_indexes.sql`, `backend/sql/drop_legacy_report_rpcs.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql backend/server.js docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Make founder month chips jump or range-select
- What: Changed the founder dashboard month chips so a plain click always jumps to a single month, while Shift/Ctrl/Cmd-click deliberately extends the active range. Added small modifier-key hints beside the Orders, Products, and Customers month rows and kept the shared range state behavior intact across tabs.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Speed up founder Products and Customers
- What: Reworked the founder Products RPC to filter on `order_date_ist` and use narrower indexes, and rewrote the founder Customers RPC to bulk-load identity history instead of running correlated lifetime probes per order. This keeps the existing metrics and JSON shape intact while reducing first-load query work.
- Files: `backend/sql/founder_dashboard_products.sql`, `backend/sql/founder_dashboard_customers.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check -- backend/sql/founder_dashboard_products.sql backend/sql/founder_dashboard_customers.sql`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Compact P&L month filter row
- What: Tightened the founder P&L month control so the picker stays compact and the status chips sit beside it in the same row where space allows. Reduced the month input width, height, and padding without changing the selected value or date-picker behavior.
- Files: `frontend/founder-dashboard.html`
- Verification: static layout check of the P&L toolbar in `frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Revert strict customer cancellation filter
- What: Rolled back the last customer-metric adjustment so the founder Customers tab returns to the earlier range-based calculation path. Removed the extra cancellation-only exclusions and restored the previous repeat-rate basis and dashboard copy.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`
- Verification: `npm.cmd test` from `backend` (pending rerun after rollback)
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Match founder customer metrics to Shopify cancellation rules
- What: Updated the founder Customers RPC so cancelled Shopify orders are excluded from customer metrics and the returned repeat-rate field uses the Shopify-validated unique-customer basis. Also tightened the dashboard copy to say customer buckets are range-based, non-cancelled, and overlapping when the same customer places both a first and repeat order in one range.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`
- Verification: `npm.cmd test` from `backend` (pending rerun after PowerShell `npm` script policy failure)
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Standardize founder order-date windows on UTC bounds
- What: Switched founder Orders, P&L, Products, Customers, and the report-facts refresh path to use IST-derived UTC timestamp bounds for order-created-date filtering. Added a raw `report_order_facts.order_date` index and updated the founder Products partial index so the new range predicates stay index-backed.
- Files: `backend/sql/founder_dashboard_orders.sql`, `backend/sql/founder_dashboard_pnl.sql`, `backend/sql/founder_dashboard_products.sql`, `backend/sql/founder_dashboard_customers.sql`, `backend/sql/report/report_order_facts.sql`, `backend/sql/report/report_indexes.sql`
- Verification: `rg -n "order_date_ist >= p\\.start_date|order_date_ist <= p\\.end_date|order_date_ist >= p_from_date|order_date_ist <= p_to_date|order_date >= b\\.ts_start|order_date < b\\.ts_end_exclusive" backend/sql/...`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Align founder customers AOV to P&L and allow overlapping segments
- What: Reworked the founder Customers SQL so New and Returning customer counts can overlap when a customer places both their first and repeat orders inside the same range, and switched the Customers API to source its AOV card from the P&L net-sales calculation for the same selected range. Also added indexed prior-order probes on `shopify` to make the lifetime classification path cheaper than the old lifetime-ranking approach.
- Files: `backend/sql/founder_dashboard_customers.sql`, `backend/server.js`, `frontend/founder-dashboard.html`
- Verification: `node --check backend/server.js`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Move founder marketing and P&L math backend-side
- What: Added a backend founderMetrics service plus a new `/api/founder/marketing` route, moved P&L summary derivation into backend responses, and trimmed the founder dashboard so it only renders server-derived marketing and P&L values. Marketing now uses delivered-sales ROAS, current-month spend proration, and customer-share return %.
- Files: `backend/services/founderMetrics.js`, `backend/server.js`, `backend/test/founderMetrics.test.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`
- Verification: `npm.cmd test` from `backend/`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Add P&L net sales row and side percentages
- What: Updated the founder P&L drawer to show net sales, delivered/cancelled/RTO side percentages, and Basic Sales percentage badges on all direct and indirect cost rows without changing backend or SQL.
- Files: `frontend/founder-dashboard.html`
- Verification: `npm.cmd test` from `backend/`; frontend text/row checks in `frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Align P&L bleed formula
- What: Updated the founder P&L Bleed on Sales % calculation to use platform-level performance over Basic Sales, and fixed the explanatory note to match the displayed formula.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `rg -n "Bleed on Sales %|bleedOnSalesPct|Basic Sales - Ad Spends - Total Indirect Exp" frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-07 - Share report fact timeout splitting
- What: Moved the retry-and-split refresh helper into `backend/services/updateMasterOrders.js` so both the sync path and the report backfill script use the same timeout recovery. Also lowered the default `REPORT_REFRESH_BATCH_SIZE` to 200 so refresh RPCs are less likely to hit statement timeouts.
- Files: `backend/services/updateMasterOrders.js`, `backend/scripts/refresh-report-facts.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/services/updateMasterOrders.js`; `node --check backend/scripts/refresh-report-facts.js`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Fix report fact refresh column mismatch
- What: Restored the missing `shopify_taxes_total`, `shopify_lineitem_qty_total`, and `shopify_lineitem_qty_parsed_count` expressions in `refresh_report_order_facts` so the final `SELECT` again matches the `INSERT` target list. That resolves the `INSERT has more target columns than expressions` failure during the month-wise backfill.
- Files: `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: confirmed the `INSERT` and final `SELECT` now each have 70 top-level expressions; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Backfill report facts and switch P&L GST to 18%
- What: Changed founder P&L to estimate delivered GST from delivered sales at a flat 18% and added a month-wise `refresh-report-facts` operator script that pages `master_orders` by IST month, chunks `refresh_report_order_facts` calls, and retries timeouts by splitting batches. Also documented the new command in `CLAUDE.md`.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `backend/scripts/refresh-report-facts.js`, `backend/services/updateMasterOrders.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/scripts/refresh-report-facts.js`; `node --check backend/services/updateMasterOrders.js`; `npm.cmd test` from `backend`; `git diff --check -- CLAUDE.md backend/scripts/refresh-report-facts.js backend/services/updateMasterOrders.js backend/sql/founder_dashboard_pnl.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Fix founder P&L loading crash
- What: Corrected `loadPnl()` in the founder dashboard so it updates the existing `el.pnlStatus` and `el.pnlStatePill` DOM nodes instead of writing to undefined `state` fields. That removes the startup TypeError that prevented the P&L fetch from running.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `rg -n "state\\.pnlStatus|state\\.pnlStatePill|state\\.pnl[A-Z]" frontend/founder-dashboard.html`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Speed up founder P&L refresh
- What: Moved founder P&L off live Shopify lookups and onto precomputed `report_order_facts` columns, then cached the monthly metrics in-process so repeat opens are fast. Also stopped Marketing from eagerly fetching P&L during the initial dashboard load.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_pnl.sql`, `backend/server.js`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `npm.cmd test` from `backend`; `git diff --check -- backend/server.js backend/sql/report/report_order_facts.sql backend/sql/founder_dashboard_pnl.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Harden founder SKU quantity parsing
- What: Updated the founder Products and P&L SQL parsers so Shopify line item quantities accept `x`, uppercase `X`, and the multiplication symbol `×` consistently. This prevents valid rows from falling into the unparsed path and keeps product counts plus packaging buckets aligned.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: targeted source review of both `regexp_match` parsers; `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_pnl.sql backend/sql/founder_dashboard_products.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Promote founder P&L to a section and tighten RPC lookup
- What: Moved founder P&L from a hero-triggered drawer into a first-class founder section so it behaves like Orders, Products, and Customers. Tightened the P&L RPC by replacing the broad Shopify join-plus-dedup pass with per-order lateral lookups backed by a matching normalized-order-key index, which should remove the worst Shopify-side sort cost.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_pnl.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Add founder P&L drawer and MER wiring
- What: Reintroduced founder P&L as a month-wise backend RPC plus a slide-in dashboard drawer, added `website_team_cost` to Monthly Inputs, and wired the Marketing MER tile to the same P&L snapshot instead of a placeholder. Packaging cost stays client-derived from qty buckets so the drawer can show the visible bucket breakdown without duplicating SQL.
- Files: `backend/sql/founder_dashboard_pnl.sql`, `backend/sql/founder_monthly_inputs.sql`, `backend/server.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline-script syntax compile for `frontend/founder-dashboard.html`; `npm.cmd test` from `backend`; `git diff --check -- backend/server.js backend/sql/founder_monthly_inputs.sql backend/sql/founder_dashboard_pnl.sql frontend/founder-dashboard.html CLAUDE.md docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Fix founder marketing return percentage
- What: Corrected the Marketing section's `Return %` card to use returning customers divided by total customers for the selected month, instead of reusing the customers RPC's order-based repeat-rate field. This keeps the tile aligned with its label and the adjacent New/Return customer counts.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of marketing metric parsing and rendering
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Promote founder marketing into its own section
- What: Moved Marketing out of the fixed founder sidebar block and into a first-class founder section with its own nav button, hero state, month picker, and query-state pills. Reused the same frontend-computed marketing metrics and kept the existing Monthly Inputs plus Customers RPC composition unchanged.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of section nav, hero sync, month picker wiring, and marketing status states
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Add founder marketing overview sidebar
- What: Added a compact Marketing panel to the founder dashboard sidebar with its own month picker, pulling spend from Monthly Inputs and customer/revenue metrics from the existing Customers RPC. The panel computes Total Spend, ROAS, CAC, and Return % on the frontend, keeps MER as a placeholder, and degrades gracefully when one data source fails or a month has no spend row.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of marketing panel HTML/CSS/JS wiring; `npm.cmd test` from `backend`; `git diff --check -- frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Simplify founder customer sales and AOV presentation
- What: Removed the Repeat Rate KPI from the founder Customers UI and tightened the copy so Sales and AOV are described exactly as the current RPC computes them: summed eligible order values excluding cancelled and RTO orders, with AOV dividing by the same eligible order count. Left refund-deducted Shopify Total Sales out of scope because that data is not modeled in this RPC path.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of customer KPI rendering and copy; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Match founder customers to Shopify returning-order semantics
- What: Reworked the founder Customers RPC to classify New vs Returning at the order level using lifetime Shopify history at purchase time, including guest-email identity matching. Updated the founder dashboard copy and table share column to reflect overlapping segment customer counts and order-based repeat rate semantics.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Include EX orders in founder customers
- What: Removed the `EX-` order exclusion from the founder Customers SQL so customer counts, New vs Returning classification, and range activity all include exchange orders. Revenue and AOV still exclude cancelled and RTO orders only.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Fix founder new vs returning customer segmentation
- What: Corrected the founder Customers segmentation so New means no earlier non-EX Shopify order before the selected range and Returning means at least one earlier non-EX Shopify order before the selected range. Kept revenue and AOV logic unchanged, still excluding cancelled and RTO orders.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/sql/founder_dashboard_customers.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Fix Monthly Inputs null hint reference
- What: Removed the stale `monthlyInputsHint` DOM write from the founder Monthly Inputs toolbar so loading the section no longer throws `Cannot set properties of null`. The toolbar remains compact and the view/edit/save flow is unchanged.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `rg -n "monthlyInputsHint" frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Compact founder monthly inputs toolbar
- What: Replaced the tall Monthly Inputs control stack with a compact toolbar row that keeps the month selector, load/edit/save actions, and status chips together on desktop while still wrapping cleanly on smaller screens. Also tightened the lower header copy to avoid duplicate Monthly Inputs emphasis.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Rebalance founder monthly inputs layout
- What: Reworked the Monthly Inputs form into a true two-column layout with the left column stacking Product and Ads above Team and Creative, the right column holding Shipping and Platform, and notes spanning the full width below. Inputs now render at normal height and the form uses top-aligned natural card heights instead of stretching.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Add view/edit lock for founder monthly inputs
- What: Changed the Monthly Inputs flow to load a month in view-only mode first, then require an explicit Enable Edit toggle before fields become writable. Saving still overwrites the single row for that month via upsert, so there is no separate edit history.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Compact founder Product and Ads inputs
- What: Tightened the Product and Ads Monthly Inputs card so it uses a denser layout and shorter copy, matching the visual weight of the Shipping and Team sections. The field order and saved payload stayed unchanged.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Group founder monthly inputs fields
- What: Reorganized the founder Monthly Inputs form into grouped sections so ads, shipping/platform, and team/creative costs read as a structured form instead of one flat list. The saved payload and database shape did not change.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Replace founder P&L with monthly inputs
- What: Removed the founder P&L dashboard route/SQL surface and replaced it with a direct-table Monthly Inputs section on the founder dashboard. The new flow uses `founder_monthly_inputs`, keeps the shared month parsing and money validation helpers, and drops the retired P&L table/RPCs from the SQL editor script.
- Files: `backend/server.js`, `backend/sql/founder_monthly_inputs.sql`, `backend/sql/founder_dashboard_pnl.sql`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline-script syntax compile for `frontend/founder-dashboard.html`; `npm.cmd test` from `backend`; `git diff --check`
- Commit(s): `6b3a9c1` Replace founder pnl with monthly inputs

## 2026-07-06 - Match founder returning customers to Shopify order history
- What: Persisted Shopify `numberOfOrders` into `shopify_customers.orders_count` and changed the founder Customers RPC to classify New vs Returning from placed-order history instead of revenue-only orders. Revenue, AOV, and other sales metrics still exclude cancelled and RTO orders; only the lifetime classification basis changed.
- Files: `backend/shopify/customers/customerSync.js`, `backend/sql/add_shopify_customers.sql`, `backend/sql/founder_dashboard_customers.sql`, `backend/test/shopifyCustomers.test.js`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; `git diff --check -- backend/shopify/customers/customerSync.js backend/sql/add_shopify_customers.sql backend/sql/founder_dashboard_customers.sql backend/test/shopifyCustomers.test.js`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Count Shopify fulfilled manual orders as delivered in founder facts
- What: Updated `refresh_report_order_facts` so founder dashboards treat non-cancelled `FULFILLED` orders with `courier_service = 'Other'` as delivered, which covers manually delivered Shopify orders that never get a courier-side `DELIVERED` status. Kept the change narrow to the facts builder and aligned `current_final_status` with the delivered flag.
- Files: `backend/sql/report/report_order_facts.sql`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; live Supabase trace of orders `57485` and `61149`; `git diff --check -- backend/sql/report/report_order_facts.sql docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-07-06 - Tune founder dashboard SQL for index-backed execution
- What: Reworked the founder Customers, Products, and Orders RPC SQL to avoid full-history scans and unblock the intended indexes without changing the JSON payloads. The customer path now limits lifetime fallback to active customers missing usable `shopify_customers` AOV, drops the redundant Shopify customer lookup index, and keeps the manual Supabase SQL-editor apply step explicit; the pre-existing `idx_shopify_order_clean_created_at` was left alone because it uses a different normalized order-key expression.
- Files: `backend/sql/founder_dashboard_customers.sql`, `backend/sql/founder_dashboard_products.sql`, `backend/sql/founder_dashboard_orders.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check -- backend/sql/founder_dashboard_customers.sql backend/sql/founder_dashboard_products.sql backend/sql/founder_dashboard_orders.sql`; `npm.cmd test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Use Shopify customer history for founder returning customers
- What: Updated the Founder Customers RPC so lifetime customer classification is matched by `customer_id` against `shopify_customers`, using raw Shopify order history only as a fallback when the customer snapshot is missing. This keeps in-range counts on placed orders while grounding returning/new logic in the broader historical customer dataset.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of `shopify_customers` join and fallback flow; `cmd /c npm test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Align founder returning customer rate with Shopify
- What: Changed the Founder Customers segmentation so returning customers are defined by first-ever Shopify order date before the selected range, matching Shopify's returning customer rate logic. Kept total customer counts based on all placed orders, while sales and AOV continue to exclude cancelled and RTO orders.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: targeted source review of new/returning classification and customer copy; `cmd /c npm test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Rebase founder customers dashboard on Shopify orders
- What: Rewrote `get_founder_customers_dashboard` to count customers from Shopify order activity instead of delivered-only report facts, including cancelled orders and ordered-value AOV/revenue so the Customers tab aligns with Shopify's definition. Also updated the Founder Dashboard customer copy to describe the new counting logic.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: source review of the rewritten SQL/CTE flow and removed delivered-only filters; `cmd /c npm test` from `backend`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Fix founder report date bucketing to Shopify IST
- What: Updated `refresh_report_order_facts` so report sale dates prefer the earliest Shopify `created_at` per order, with `master_orders.order_date` kept as a fallback for non-Shopify orders. Added a matching Shopify normalized-order-date index so full and scoped fact refreshes can rebuild founder month buckets without re-scanning the whole table inefficiently.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/report/report_indexes.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check -- backend/sql/report/report_order_facts.sql backend/sql/report/report_indexes.sql docs/WORKLOG.md`; targeted source review of founder dashboards using `report_order_facts`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Simplify founder customers metrics to AOV
- What: Removed the unhelpful top-customers lifetime-value block from the founder Customers dashboard and replaced the LTV KPI with selected-range delivered AOV. The Customers RPC now returns `avgOrderValue` instead of LTV-style sales-per-customer aggregates, which also trims unnecessary SQL work from the endpoint.
- Files: `backend/sql/founder_dashboard_customers.sql`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- backend/sql/founder_dashboard_customers.sql frontend/founder-dashboard.html docs/WORKLOG.md`
- Commit(s): (pending commit in this working tree)

## 2026-10-06 - Normalize reporting date boundaries and repair IST fact dates
- What: Audited date-range resolution, temporal column types, and report SQL. Updated the affected reporting RPCs to compare UTC-naive timestamps against UTC wall-clock bounds derived from IST calendar dates, and replaced fixed `5 hours 30 minutes` arithmetic with explicit UTC-to-IST conversion. Repaired 117 stale `report_order_facts.order_date_ist` values from their existing `order_date` timestamps. These facts have no corresponding `master_orders` rows, so they were corrected in place instead of calling the refresh function that would delete them.
- Files: `CLAUDE.md`, `backend/sql/get_agent_performance_report.sql`, `backend/sql/get_cod_confirmation_orders_paginated.sql`, `backend/sql/get_daily_ndr_work_report.sql`, `backend/sql/get_operations_report.sql`, `backend/sql/get_ops_workspace_orders_paginated.sql`, `backend/sql/get_recent_transitions_report.sql`, `backend/sql/get_report_summary.sql`, `backend/sql/get_workspace_orders_paginated.sql`, `backend/sql/report/report_order_facts.sql`, `backend/sql/update_order_journey_logs.sql`, `docs/WORKLOG.md`
- Verification: Applied the reviewed function definitions to live Supabase; confirmed IST July bounds resolve to `2026-06-30 18:30:00` and `2026-07-31 18:30:00` as UTC-naive values. Confirmed 117 fact dates were repaired, remaining date mismatches are zero, the old fixed-offset and `last_action_at::date` patterns are gone, and all 117 repaired rows were updated. `git diff --check`; no application tests run.
- Commit(s): none

## 2026-10-06 - Recover 550 ml bottle product sales with blank Shopify SKUs
- What: Traced September 2026 Founder Products totals to Shopify rows where Mellow Mist and Soothing Slate line items have blank SKUs and are imported as `NO SKU`, so the exact-SKU product-map join dropped them. Added a title-based fallback for the three known 550 ml color variants and applied the function update to live Supabase; Shopify variant SKUs should also be corrected at source.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: Read-only Supabase inspection found the prior RPC totals of 94 for `GLS-CG-202` (mapped as blue), 2 for `GLS-CG-201` (grey), and 2 for `GLS-CG-203` (green). After applying the function update, the live September RPC returned 112 grey, 97 green, and 94 blue. `git diff --check` passed; no application tests run.
- Commit(s): none

## 2026-07-04 - Optimize founder customers dashboard query path
- What: Reworked the founder Customers RPC to stop deduplicating the full historical `shopify` table on every request. The query now starts from range-active delivered orders, derives the active customer set, then expands to lifetime history only for those customer IDs, with new partial indexes added for the delivered-facts and Shopify customer lookup paths.
- Files: `backend/sql/founder_dashboard_customers.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check -- backend/sql/founder_dashboard_customers.sql`; targeted source review of the rewritten CTE flow and added indexes
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Add founder customers dashboard tab and RPC
- What: Added a delivered-only Customers dashboard path for founders with a new Supabase RPC, cached admin API route, and inline founder-dashboard tab covering total/new/returning customers, repeat rate, LTV, segment splits, and top customers. The SQL is still manual-apply: `backend/sql/founder_dashboard_customers.sql` must be run in the Supabase SQL editor before the new route works.
- Files: `backend/sql/founder_dashboard_customers.sql`, `backend/server.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline-script syntax compile for `frontend/founder-dashboard.html`; `npm.cmd test` from `backend`; targeted review of `backend/sql/founder_dashboard_customers.sql`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Optimize founder products dashboard query path
- What: Reworked the founder Products RPC to source delivered-order eligibility from `report_order_facts` instead of rebuilding RTO and delivered status from raw courier tables on every request. Added targeted lookup indexes and removed the redundant Shopify `distinct on (s.id)` pass so large month ranges do less scanning before SKU parsing and expansion.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: `git diff --check -- backend/sql/founder_dashboard_products.sql`; targeted source review of `backend/sql/founder_dashboard_products.sql` against `backend/sql/report/report_order_facts.sql`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Add founder products hover tooltip and SKU allocation column
- What: Extended the founder Products tab so the category donut shows a shared hover tooltip with category, sold quantity, and allocation percentage. Added an Allocation % column to the SKU-wise sales table so each SKU shows its share of total delivered units in the selected range.
- Files: `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: inline-script syntax compile for `frontend/founder-dashboard.html`; `git diff --check -- frontend/founder-dashboard.html`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Add founder products dashboard tab and RPC
- What: Added a new founder Products tab with shared month-range controls, delivered-only SKU/category sales rendering, and a new Supabase RPC plus API route to serve the aggregated product dashboard payload. Kept the scope inline to the existing founder page and mirrored the existing founder orders cache and auth behavior.
- Files: `backend/sql/founder_dashboard_products.sql`, `backend/server.js`, `frontend/founder-dashboard.html`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `npm.cmd test` from `backend`; inline-script syntax compile for `frontend/founder-dashboard.html`; `node --check backend/server.js`; targeted diff review of SQL/API/frontend/docs changes
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Validate Supabase delivered SKU sales query inputs
- What: Verified the live Supabase schemas and profiled Shopify, courier, mapping, and master-order data to design a production PostgreSQL query for delivered sales quantity by date and SKU. Confirmed the stable Shopify line-item key, checked duplicate and unmapped SKU patterns, and aligned delivered-order logic with the app's canonical master-order status model.
- Files: `docs/WORKLOG.md`
- Verification: read-only Supabase schema probes; full paginated validation scans of `shopify`, `product_map_items`, and `master_orders`; source review of `backend/shopify/orders/orderSync.js`, `backend/sql/update_master_orders.sql`, and `backend/sql/report/report_order_facts.sql`
- Commit(s): (pending commit in this working tree)

## 2026-07-04 - Remove Ozontel legacy fallback and add productive hours
- What: Removed the `break_name` compatibility path from the Ozontel agent-login import so the sync now requires the real `break` column, and updated the team-performance report logic so `pause` rows with `MeetingReview` count toward productive time. Also kept the OFD / NDR / RTO report layout aligned with the new productive-hours column and dropped the `NDR to RTO` display block.
- Files: `backend/scripts/sync.js`, `backend/sql/get_team_performance_dashboard.sql`, `frontend/report.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/scripts/sync.js`; inline-script compile check for `frontend/report.html`; `npm.cmd test` from `backend/`; manual source review of `backend/sql/get_team_performance_dashboard.sql`
- Commit(s): (pending commit in this working tree)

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

## 2026-07-08 - Reduce workspace/report load amplification
- What: Added short-lived caching and in-flight dedupe for ABC workspace list fetches, invalidated that cache on ABC mutations, and made report-fact refreshes queue/debounce instead of firing synchronously from every write path. Also scoped partial master-order refresh work to the touched courier rows and added abort/stale-request protection to the ABC, COD, OPS, and Work workspace loaders.
- Files: `backend/server.js`, `backend/sql/update_master_orders.sql`, `backend/sql/report/report_order_facts.sql`, `frontend/abc-workspace.html`, `frontend/ops-workspace.html`, `frontend/cod-confirmation.html`, `frontend/work.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `git diff --check`
- Commit(s): (pending commit in this working tree)

## 2026-07-22 - Exclude terminal RTO orders from transit thresholds
- What: Restricted RTO transit-day filtering to RTO orders whose normalized status is in transit or returning, while leaving All Transit visibility unchanged. Updated the workspace card display so canonical terminal RTO rows read “RTO Delivered” and no longer accrue transit-day messaging.
- Files: `backend/sql/get_workspace_orders_paginated.sql`, `backend/server.js`, `frontend/work.html`, `backend/scripts/test-work-ui.js`, `docs/WORKLOG.md`
- Verification: `node scripts/test-work-ui.js` (56 passed); `npm.cmd test` from `backend/` (44 passed); `git diff --check`.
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
## 2026-07-27 - Optimize OPS workspace RPC
- What: Reworked the OPS workspace pagination SQL around a narrow materialized candidate scope, early filtering/visibility, ID pagination, and page-only wide-row/JSON expansion. Consolidated the deployed array signature and added the missing AWB-generated and fulfillment-status filtering behavior.
- Files: `backend/sql/get_ops_workspace_orders_paginated.sql`
- Verification: `git diff --check`; live baseline and EXPLAIN results reviewed (781 ms broad request with temp spill, 97 ms filtered request without spill).
- Commit(s): pending in working tree
## 2026-07-27 - Optimize operational workspace RPC
- What: Reworked `get_workspace_orders_paginated` around a narrow candidate scope, candidate-scoped journey/action lookups, early queue/filter evaluation, ID-first pagination, and page-only wide-row JSON expansion. Added request-abort propagation for workspace rows and export RPC calls.
- Files: `backend/sql/get_workspace_orders_paginated.sql`, `backend/server.js`
- Verification: `node --check backend/server.js`; `npm.cmd test` (44 passed); `node scripts/test-work-ui.js` (56 passed); `git diff --check`.
- Commit(s): pending in working tree
## 2026-08-24 - Audit Team Performance productive-hour rules
- What: Audited the Team Performance productive-hours calculation and documented the event keywords and pause/break exception in the task response. No application behavior was changed.
- Files: `backend/sql/get_team_performance_dashboard.sql`, `backend/server.js`, `docs/WORKLOG.md`
- Verification: Read-only inspection of the Team Performance RPC filter and API route wiring.
- Commit(s): (pending commit in this working tree)
## 2026-09-03 - Permission redesign implementation in progress
- What: Added additive granular permission and C2P/CS tag SQL, centralized ADMIN-effective permission handling, rewired backend workspace/report/incentive gates, added workspace page redirects, and updated client navigation and portal access checks. Incentive Engine remains to be fully moved from report.html into the Founder Dashboard.
- Files: backend/sql/add_granular_permissions.sql, backend/sql/add_employee_c2p_and_cs_tags.sql, backend/sql/report/report_order_facts.sql, backend/server.js, backend/scripts/manage-user.js, frontend/*.html, frontend/js/premium-ux.js
- Verification: `node --check backend/server.js`; `cd backend && npm.cmd test` (58 passed). Supabase SQL was not run.
- Commit(s): none
## 2026-09-03 - Complete Incentive Engine separation pass
- What: Removed the Incentive Engine navigation/section from Report and added a Founder Dashboard Incentive Engine section gated by founder dashboard access. Report scripts now parse cleanly without the removed DOM.
- Files: frontend/report.html, frontend/founder-dashboard.html
- Verification: Inline JavaScript compilation for report, founder dashboard, and users pages; backend syntax check; `cd backend && npm.cmd test` (58 passed); `git diff --check`.
- Commit(s): none
## 2026-09-03 - Finish report and founder incentive routing
- What: Removed the Incentive Engine navigation and rendered section from Report, kept report initialization limited to the four report types plus Team Performance, and added a month-selectable Founder Dashboard Incentive Engine view using the founder access gate.
- Files: frontend/report.html, frontend/founder-dashboard.html
- Verification: Node syntax checks for backend and affected inline scripts; `cd backend && npm.cmd test -- --test-reporter=dot` (58 passed); `git diff --check`.
- Commit(s): none
## 2026-09-03 - Complete report access fallback
- What: Added an explicit no-report-access empty state and ensured an unauthorized report query falls back to the first permitted report tab. Founder Incentive Engine settings are editable through the founder-gated view.
- Files: frontend/report.html, frontend/founder-dashboard.html
- Verification: Inline JavaScript compilation; backend syntax check; `cd backend && npm.cmd test -- --test-reporter=dot` (58 passed); `git diff --check`.
- Commit(s): none
## 2026-09-03 - Complete Founder Incentive controls
- What: Added founder-gated agent listing, add/remove assignment actions, editable monthly settings, and target/rate ladder rendering to the Founder Incentive Engine. Team-performance assignment mutations now allow Founder Dashboard users for this workflow.
- Files: backend/server.js, frontend/founder-dashboard.html
- Verification: Backend syntax check, affected inline-script compilation, `cd backend && npm.cmd test -- --test-reporter=dot` (58 passed), `git diff --check`.
- Commit(s): none
## 2026-10-07 - Add ABC retention campaign eligibility window
- What: ABC now shows only leads older than 30 hours whose matching phone/email has no Shopify order during the lead's first 30 hours. The rule applies before ABC counts, pagination, searches, work filters, administrator visibility, assignment and save checks. Added Shopify contact indexes, atomic ABC assignment SQL, cache invalidation after Shopify imports, and explanatory UI text.
- Files: `backend/sql/get_abc_workspace_orders_paginated.sql`, `backend/sql/save_abc_workspace_case.sql`, `backend/sql/assign_abc_workspace_tickets.sql`, `backend/sql/abc_retention_window.sql`, `backend/server.js`, `frontend/abc-workspace.html`
- Runbook: `docs/ABC_RETENTION_WINDOW_ROLLOUT.md` records the manual SQL order, assigned-ticket safety checks, post-apply verification, and cache guidance.
- Rollout: Apply `abc_retention_window.sql`, then the updated ABC listing, assignment and save SQL files in Supabase SQL Editor. Repository edits do not change the live database.
- Rollout safety: Existing assigned ABC tickets remain visible and can be completed; the 30-hour/order rule applies when new tickets are claimed and after an assigned ticket is released.
- Verification: `node --check backend/server.js`; `git diff --check`. Live SQL verification and deployment remain separate authorized steps.

## 2026-10-26 - Convert Founder creator cards into quotation tabs

- What: Replaced the oversized Instagram Creator cards with a compact table under three tabs: Accepted, Negotiate (Pending), and Creators List. Creators List remains the permanent master list and orders loaded creators by their newest creation, follow-up, or quotation-decision activity. Accepted uses Creator, Instagram, Topic, Active Ad Link, Domain, Reach, Language, and Active Time columns, with backend-dependent values left as placeholders. Negotiate (Pending) uses Creator, Instagram, Topic, Next Follow-Up, Quoted Price, Price from Founder, and Accept/Reject columns; the founder price is a frontend placeholder pending its persistence design. Declined decisions remain visible in Creators List. Added founder-only quotation-decision routes and a nullable decision model that remains separate from follow-up progress.
- Files: `frontend/founder-dashboard.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_quotation_status.sql.tmp`, `CLAUDE.md`, `PROJECT_BRAIN.md`.
- Rollout: The table works with the current creator data. Accept, Negotiate, and Decline actions require the ignored additive SQL file to be manually applied in Supabase with separate explicit authorization. No live SQL was applied.
- Verification: backend syntax check; Founder Dashboard inline-script compilation; `git diff --check`; restarted the local service and confirmed `/login.html` returns 200 while the new quotation endpoint returns 401 without a session. Automated tests were not run.
- Commit(s): pending in working tree.
## 2026-10-27 - Guard Team Dashboard creator visibility by team
- What: Added a frontend team check so Social renders only `SOCIAL` creators and Marketing renders only `MARKETING` creators, even if an API response contains an unexpected team row.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend syntax checks, focused core/frontend tests: 20 passed and one unrelated existing `contacted_at` assertion failed; no live database changes.
- Rollout: Restart the backend after deploying the filtered API code, then refresh the page.
- Commit(s): pending in working tree

## 2026-10-27 - Make creator-team migration compatible with older creator schema
- What: Removed the migration's direct dependency on optional `total_amount_spent`; the team-scoped RPC now preserves any optional columns present in the live `influencers` row through `to_jsonb`.
- Files: `backend/sql/add_creator_team.sql.tmp`, `docs/WORKLOG.md`
- Verification: SQL source review, backend syntax check, and `git diff --check`; no live SQL was run by the agent.
- Rollout: Rerun the corrected `backend/sql/add_creator_team.sql.tmp` in Supabase.
- Commit(s): pending in working tree

## 2026-10-27 - Store uppercase creator team assignments
- What: Confirmed the Supabase creator-team column stores `SOCIAL` or `MARKETING`, based on the Team Dashboard tab used to save the creator. The API still accepts case-insensitive team filters and normalizes them before querying.
- Files: `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/add_creator_team.sql.tmp`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Backend syntax and focused creator tests; no live SQL or deployment actions.
- Rollout: Apply `backend/sql/add_creator_team.sql.tmp` manually in Supabase with explicit authorization.
- Commit(s): pending in working tree
## 2026-10-27 - Show creator source in Founders Dashboard
- What: Added a Saved By column to the Founders Dashboard Creators List. It displays `SOCIAL` or `MARKETING` from the persisted `creator_team` value; Team Dashboard list columns remain unchanged.
- Files: `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Backend syntax and focused creator tests: 20 passed and one unrelated existing `contacted_at` assertion failed; no live database changes.
- Commit(s): pending in working tree
## 2026-10-27 - Complete creator-team SQL rollout compatibility
- What: Updated the additive team migration to replace the existing creator-save RPC so the selected tab is actually persisted. Also made the optional metrics and quotation migrations safe for the current schema and preserved `creator_team` when metrics are enabled.
- Files: `backend/sql/add_creator_team.sql.tmp`, `backend/sql/add_creator_metrics.sql.tmp`, `backend/sql/add_creator_quotation_status.sql.tmp`, `docs/WORKLOG.md`
- Verification: SQL source review and `git diff --check`; no live SQL was run by the agent.
- Rollout: Rerun the corrected team migration, then apply the optional creator migrations in the documented order.
- Commit(s): pending in working tree
## 2026-10-27 - Remove partnership totals from Add Creator
- What: Removed Actual Amount Spent and Ads Running Currently from the Add Creator form and create payload. Existing creator cards retain the separate Update Totals action for later entry.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Backend syntax checks and focused core/frontend tests: 20 passed and one unrelated existing `contacted_at` assertion failed; no live database changes.
- Commit(s): pending in working tree
## 2026-10-27 - Repair team assignment after creator save
- What: Added a backend fallback that corrects `creator_team` to the selected `SOCIAL` or `MARKETING` value when an older live create RPC returns the column default instead of the submitted team.
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `docs/WORKLOG.md`
- Verification: Creator API/core/frontend checks: 27 passed and one unrelated existing `contacted_at` assertion failed; `git diff --check` passed.
- Rollout: Restart/deploy the backend after this change and rerun the corrected team migration to update the live create RPC.
- Commit(s): pending in working tree

## 2026-10-29 - Move execution form off Payment action
- What: Routed the frontend-only contract, delivery, payment-terms, and total-cost form to the unlocked Execution workflow circle. Disabled the hero Payments action and Payment workflow circles until the payment workflow is implemented.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused frontend workflow tests passed; `git diff --check` passed. No backend or live Supabase changes.
- Rollout: None; frontend-only behavior is served by the existing local Express service.
- Commit(s): pending in working tree

## 2026-10-29 - Add execution product picker with quantities
- What: Added an authenticated product-list endpoint backed by `public.product_map_items.component_name`. Replaced the multi-select with compact product dropdown rows, a `+ Add product` action, per-product quantities, duplicate-row support, and a total item count in the frontend execution draft.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Node syntax checks, focused product/workflow tests passed, and no live Supabase SQL was run.
- Rollout: No schema rollout. The existing service must be restarted/redeployed for `GET /api/influencers/products` to be available.
- Commit(s): pending in working tree

## 2026-10-29 - Bind Execution form to the clicked creator
- What: Removed the creator dropdown from Execution. The clicked creator remains selected and is shown in the form header; Date of Negotiation Close is presented first and reflects the Founder acceptance timestamp. Product rows remain dropdown-only with quantities.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Execution frontend test passed; no backend or live Supabase changes.
- Rollout: None beyond the already restarted local service.
- Commit(s): pending in working tree

## 2026-10-29 - Restore local Supabase authentication connectivity
- What: Diagnosed the local login 500 response as a sandbox-launched Node process being unable to connect to Supabase (`EACCES` during employee lookup). Restarted the existing Express service with network access enabled.
- Files: `docs/WORKLOG.md`
- Verification: `/health` and `/login.html` return 200; a deliberately invalid credential now returns the expected 401 instead of a server error. No application code or live data was changed.
- Rollout: Keep the local server running with network access when authentication or Supabase-backed routes are needed.
- Commit(s): pending in working tree

## 2026-10-29 - Persist Execution form data through Supabase
- What: Added protected `PATCH /api/influencers/:id/execution` persistence, server-side validation and cost calculation, Founder confirmation timestamp capture, Supabase Storage contract upload, and frontend multipart save handling. Products and quantities are stored as JSONB on the existing creator row.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Node syntax checks, focused Execution normalization/save tests, `git diff --check`, and localhost health check passed. No synthetic creator or Execution record was written to live Supabase.
- Rollout: The user applied `backend/sql/add_creator_execution_columns.sql.tmp`; the local server was restarted with network access. Contract files use the existing `GlasafeOPS` Storage bucket unless `CREATOR_CONTRACT_BUCKET` is configured.
- Commit(s): pending in working tree

## 2026-10-29 - Simplify Execution logistics fields
- What: Removed Execution Link and Execution Date from the UI. Execution saves now present only Tracking Link, Dispatch Date, and Product Reached Date; the existing database columns remain nullable for compatibility.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: Focused Execution tests and Node syntax checks passed; no live data changes.
- Rollout: None beyond the running local service.
- Commit(s): pending in working tree

## 2026-10-29 - Show saved Execution records read-only
- What: Restored the Execution Link and calendar Execution Date fields, populated completed Execution forms from Supabase values, disabled editing/upload/product additions after save, and marks the Execution workflow circle complete from `execution_saved_at`.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: Focused Execution open/save/read-only tests passed; no live data changes.
- Rollout: None beyond the running local service.
- Commit(s): pending in working tree
## 2026-10-31 - Remove advance date and amount fields from Payment
- What: Removed the Payment dialog's `Date of Advance` and `Amount Paid (Advance)` fields and their stale population logic. Execution still remains the source for the generated payment-terms text.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused frontend test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Make Payment Unpaid Balance automatic and editable
- What: Payment now initializes Unpaid Balance from the accepted creator quotation minus the Execution advance, allows a user override, and persists the edited value through the existing `execution_remaining` column.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused frontend/core tests and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Support multiple Payment AD Rights entries
- What: Added repeatable AD Rights rows with per-row totals and an always-available Add button. Existing single values remain compatible; multiple values are stored as semicolon-separated canonical strings in the existing `payment_ad_rights` text column.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused AD Rights tests and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Replace Payment Made filter with content category filter
- What: Removed the Creator List's Payment Made filter and added a content-category filter populated from standard and saved custom creator categories. Category matching applies to both the creator table and cards and loads the full paginated list when active.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused creator-list test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Deduplicate content category filter options
- What: Category filter options now deduplicate case variants such as `Lifestyle` and `lifestyle` while retaining one display label.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused category-filter test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Add Previous page to Creator List pagination
- What: Added a Previous page control to the Creator List summary pagination. It appears after moving beyond the first page and works with the existing page-size and filter behavior.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused pagination test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Link Payment date to Execution date
- What: Renamed Payment's Date of Contract field to Date of Execution, linked it to the saved Execution date, and made it read-only. Legacy payment dates remain a fallback when older records have no Execution date.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused Payment test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Enforce Payment persistence column mapping
- What: Confirmed the Payment form sends Terms, Unpaid Date, Unpaid Balance, and Invoice through the new columns; the backend now derives the stored legacy payment date from the saved Execution date so stale client values cannot override it.
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `docs/WORKLOG.md`
- Verification: focused Payment tests and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Simplify Payment AD Rights rate labels
- What: Removed the currency-per-month bracket text from all Payment AD Rights rate labels, including dynamically added rows.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused AD Rights test and `git diff --check` pending.
- Commit(s): pending in working tree

## 2026-10-31 - Open Creator List by default
- What: Direct visits to `influencer-followup.html` now open the Creator List automatically. The existing Creator List control still toggles the list closed and open, and other workspace panels can close it when selected.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused Creator List/default-open tests, `node --check server.js`, and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Make workflow filters stage-specific
- What: Creator List workflow filters now use the latest completed stage. Creators completed through Negotiation, Execution, or Payment no longer appear in earlier completed-stage filters.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: 7 focused Creator List/default-open/filter tests passed, `node --check server.js`, and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-10-31 - Add frontend AD Rights invoice controls
- What: Added an invoice upload field to every Payment AD Rights row. Any file format is accepted, the selected filename is shown, and an invoice is required when that row contains rate/month values. Per-row files are staged in the browser only for now and are not sent to the existing Payment endpoint.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused AD Rights tests, `node --check server.js`, and `git diff --check` passed.
- Rollout: No SQL or backend changes were made.
- Commit(s): pending in working tree

## 2026-10-31 - Open Payment after Execution save
- What: Successful Execution saves now close the Execution dialog and automatically open the Payment dialog for that creator.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused Execution/Payment tests, `node --check server.js`, and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-02 - Support repeat Instagram campaigns and creator history
- What: Repeat Instagram usernames now auto-mark Previously worked with us as Yes while preserving a fresh campaign form and new Supabase record. Creator List usernames open cross-campaign history with paid campaign/video totals, quoted and payment AD Rights, recorded spend, and total paid amount. Added the manual index migration needed for existing projects that still have the old unique username index.
- Files: `frontend/influencer-followup.html`, `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/create_influencer_tables.sql`, `backend/sql/allow_repeat_influencer_campaigns.sql.tmp`, `backend/test/influencerFrontend.test.js`, `backend/test/influencerCore.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: focused core/frontend tests passed (74 passed, 5 skipped), `git diff --check` passed. The Supabase migration was not applied by the agent.
- Commit(s): pending in working tree

## 2026-11-02 - Keep repeat campaigns pending approval
- What: Creator List Decision Status no longer inherits Accepted for a repeat campaign from a legacy `approach_completed` flag. Repeat campaigns remain visible with fresh Accept and Reject actions until their own quotation decision is saved.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: creator/core test run passed (75 passed, 5 skipped); syntax checks and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-02 - Autofill prior creator profile on repeat save
- What: When a prior Instagram username is detected, Add Creator now loads the saved profile fields into the new-campaign form without switching to edit mode. Duplicate-index errors now point to the manual repeat-campaign migration, which also enforces a false default for new Approach status.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/sql/allow_repeat_influencer_campaigns.sql.tmp`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused repeat-campaign tests passed; syntax checks and `git diff --check` passed. Live Supabase SQL was not applied.
- Commit(s): pending in working tree

## 2026-11-02 - Protect influencer history route ordering
- What: Confirmed the history endpoint is registered before `/api/influencers/:id` and added a regression assertion. “Invalid creator ID” on the history dialog indicates a stale backend process or deployment serving the old route map.
- Files: `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused history/page tests passed (2/2); syntax and diff checks passed.
- Commit(s): pending in working tree

## 2026-11-03 - Rename creator Marketing team to Performance
- What: Renamed the creator-team UI labels from Marketing to Performance across Creator List, Team Dashboard, Add Creator, and preview text. Existing internal `MARKETING` Supabase values and filter slugs remain unchanged for compatibility.
- Files: `frontend/influencer-followup.html`, `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `README.md`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: pending focused team-label tests and `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-03 - Format payment AD Rights in influencer history
- What: Payment AD Rights entries in Influencer History now display one semicolon-delimited entry per line without changing the stored Supabase value.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: focused history test passed; syntax and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-03 - Fix later Negotiation quotation acceptance
- What: Accepting a pending later quotation now submits that round's price as the negotiated rate instead of retaining the previous higher rate. Disabled Accept buttons also explain whether a price is missing, above the closing rate, or already renegotiated.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`
- Verification: later-quotation acceptance test passed; syntax and `git diff --check` passed.
- Commit(s): pending in working tree
## 2026-11-03 - Export filtered Creator List to CSV
- What: Added an Export CSV button to Creator List. It exports the currently filtered creator profiles with profile, assignment, metrics, decision, and workflow-stage fields, including Excel-compatible escaping and UTF-8 encoding. No backend or SQL changes were needed.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Verification: pending focused Creator List export test, syntax checks, and `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-03 - Link granular Instagram Creator permissions
- What: Wired the five manually-created `employee_users` stage permissions through Supabase employee reads, JWT user data, User Management controls/table columns, frontend workflow controls, and server-side write guards. Add Creator continues to use View + Edit; Decision, Approach, Negotiation, Execution, and Payment are independent stage permissions. Completed stages remain readable but open read-only when their stage write permission is absent.
- Files: `backend/services/authCore.js`, `backend/server.js`, `frontend/users.html`, `frontend/influencer-followup.html`, `backend/test/influencerApi.test.js`, `backend/test/influencerFrontend.test.js`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Rollout: The user reports the five Supabase columns are already applied. No SQL or live database changes were executed by the agent.
- Verification: focused API/frontend permission tests passed; the full Creator API/frontend/navigation regression passed (70 passed, 5 skipped), plus `node --check server.js`, `node --check services/authCore.js`, and `git diff --check`.
- Commit(s): pending in working tree

## 2026-11-03 - Repair User Management responsive layout
- What: Updated the User Management table widths for all 25 columns, kept the table inside its horizontal scroll container on desktop, and added a stacked card layout for mobile widths. The employee permission dialog was widened slightly so the seven Creator permission controls do not feel cramped.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: inline User Management script parsed successfully, local server returned the protected page route, and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-03 - Freeze User Management employee names
- What: Made the Employee Name header and cells sticky at the left edge of the desktop/tablet table while the remaining permission and action columns scroll horizontally. Pinned cells have opaque backgrounds, layered above scrolling cells, and a subtle separator shadow; mobile cards keep their normal flow.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: inline User Management script parsed successfully and `git diff --check` passed.
- Commit(s): pending in working tree

## 2026-11-03 - Add fixed User Management scrolling and pagination
- What: Added a fixed bottom control bar with a synchronized horizontal scrollbar and Left/Right buttons for the desktop/tablet employee table. User Management now renders 10 employees per page with visible range, page count, Previous, and Next controls; edits and status changes preserve the current page, while newly created employees return to page 1. Mobile cards remain paginated and hide horizontal controls when there is no overflow.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: inline User Management script parsed successfully; `git diff --check` passed. Boundary verification for 0, 1, 10, 11, and 25 employees was attempted with a jsdom harness but did not produce a usable result, so browser verification remains recommended.
- Rollout: No backend, API, or database changes were made.
- Commit(s): pending in working tree

## 2026-11-05 - Refine Creator List and work history
- What: Replaced the primary Add Creator tab with Creator List and placed the Add Creator action in that list. Creator Dashboard no longer has Create Work or Edit Profile actions or a separate Instagram column; the handle under each creator opens work history. Work history now uses summary cards and per-work panels with decision, quote, execution/payment details, and stage controls. Creator List names open profile editing. Creator data is deduplicated by normalized Instagram handle when paging, and Create Work retains the selected creator while its dropdown refreshes.
- Visual correction: The dashboard tables inherited a global 58px first-column width intended for numbered tables, forcing creator names and handles to wrap and collide with adjacent cells. Added explicit column widths and minimum table widths for Creator List and Creator Dashboard so narrow viewports scroll rather than crush the identity column.
- Verification: Frontend inline script parse and `git diff --check`; no server was started.
- Files: `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Rollout: Local UI changes only; no push or deployment.

## 2026-11-05 - Split creator profiles from campaign work
- What: Completed the creator workspace split into Add Creator, Create Work, and Creator Dashboard. Profiles now represent reusable creator identities; each campaign is a separate work with its own workflow, decision, status, and history. Existing creator stage routes continue through a linked legacy row, mirrored to the work record by a trigger.
- UI correction: The primary navigation is Creator List, Create Work, and Creator Dashboard. Add Creator lives inside Creator List. The dashboard opens history from the Instagram handle and shows works as separate cards. Creating a work explains that its creator is marked currently working while the work remains active.
- Database: Applied `backend/sql/creator_profiles_and_works.sql` to the configured GLASAFE Supabase project. Preflight found 167 influencer rows, 124 normalized usernames, 28 repeated-username groups, no blank usernames, no existing creator split tables, and an already non-unique username index. Verification confirmed 124 profiles, 167 works linked one-to-one with all 167 legacy rows, no orphan rows, and all profiles marked `previously_worked`. Existing records had no follow-ups to backfill; 2 works were already approved and 1 payment complete.
- Data correction: Replaced the mis-encoded separator in the 167 backfilled work titles with an ASCII hyphen. Corrected the migration source and verified no affected titles remain.
- Advisories: Existing project-wide RLS-without-policy, mutable-search-path, unindexed foreign-key, unused/duplicate-index, and Auth connection configuration advisories were observed. They are not introduced by this migration; the app accesses these tables through the service-role backend.
- Verification: Read-only Supabase count/link/status checks after migration; `node --check` on changed backend files; frontend inline script parse; `git diff --check`. No server was started and no deployment or push was performed.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `backend/sql/creator_profiles_and_works.sql`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Rollout: Code remains local. Apply/deployment sequence is documented above; `influencers` remains the compatibility source for stage writes until those endpoints move to work IDs.

## 2026-11-03 - Hide duplicate User Management table scrollbar
- What: Hid the native horizontal scrollbar on the employee table container while preserving its scrollable `scrollLeft`, leaving the fixed bottom scrollbar as the only visible horizontal scroller.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `git diff --check` passed.

## 2026-11-05 - Show work ownership and progress in Work List
- What: Added the creator profile handler and a clear work-stage/progress line to each Work List row. The progress line calls out pending Founder approval, stage readiness, and completed work.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `docs/WORKLOG.md`
- Verification: Pending inline script and backend syntax checks; no server was started.
- Rollout: Local UI/API changes only; no push or deployment.

## 2026-11-05 - Add Founder-first creator quote decisions
- What: Replaced the generic creator Dashboard with an Admin-only Founder Decision Dashboard. Saving Approach now places a work's first quote in the Founder queue. The Founder can accept the quote, set a counter-offer, or reject with a reason after opening the work details. Employees with Negotiation access record creator acceptance or submit a counter-offer from Work List; counters return to the Founder queue, and accepted prices complete Negotiation so Execution can proceed. Existing later founder counters are included in the same queue.
- Schema: Added the manual rollout artifact `backend/sql/creator_founder_decision_workflow.sql`, which adds decision/response fields, backfills eligible saved first quotes, and updates the legacy-work trigger. It has not been applied to Supabase; apply it manually before deploying the API/UI changes.
- Verification: `node --check` passed for the backend service and server; the page's main inline script parsed with `vm.Script`; `git diff --check` passed. No server, tests, live SQL, or push.
- Files: `backend/server.js`, `backend/services/influencerCore.js`, `backend/sql/creator_founder_decision_workflow.sql`, `frontend/influencer-followup.html`, `CLAUDE.md`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
- Commit(s): pending in working tree
## 2026-11-05 - Apply creator Founder decision schema
- What: Diagnosed the Creator workspace storage error using the live Supabase schema and PostgreSQL logs. The base `creator_profiles` / `creator_works` migration was already applied (124 profiles, 169 works); the Founder Dashboard failed because `creator_works.founder_decision_type` and related decision fields were missing.
- Database: Applied `backend/sql/creator_founder_decision_workflow.sql` to the configured GLASAFE Supabase project. Verified all eight Founder decision/response columns now exist on `creator_works`.
- Code: Corrected the generic missing-schema message so it names both required creator migrations.
- Verification: Read-only table/column inspection after the migration. No app server was started, and no push or deployment was performed.
- Files: `backend/services/influencerCore.js`, `CLAUDE.md`, `docs/WORKLOG.md`
## 2026-11-05 - Add explicit Founder decision details action
- What: Changed the Founder Decision Dashboard work title from a link-style click target to plain work-name text with a clearly labeled “View details” button. The button opens the same deal detail dialog.
- Verification: `git diff --check` passed; no server was started.
- Files: `frontend/influencer-followup.html`, `docs/WORKLOG.md`
## 2026-11-05 - Add Creator List filters and export
- What: Added content-category and maximum negotiated-rate filters to Creator List alongside its team filter. A creator matches the rate ceiling when any linked work has an accepted/negotiated rate at or below the amount. Added CSV export for the filtered profiles, including profile fields and one row per related work with its deal/decision/payment summary.
- API: Extended the paginated profile summary response with projected work-rate and status data; raw legacy work payloads remain server-side.
- Verification: `git diff --check` passed. No server was started.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
## 2026-11-05 - Add Work List filters and complete CSV export
- What: Added current status, assigned handler, creator name/Instagram search, and inclusive IST date-added range filters to Work List. Filters fetch remaining directory pages before matching, so they cover the complete list. Added CSV export for matching works with creator profile data, work/Founder decision fields, and every linked legacy campaign field.
- API: `/api/creator-works?includeDetails=1` now optionally returns the complete linked campaign row and complete creator profile only for the authenticated export request; normal directory responses remain lightweight.
- Verification: `git diff --check` passed. No server was started.
- Files: `backend/services/influencerCore.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
## 2026-11-05 - Verify creator follow-up workflow and Work List filters
- What: Added local mocked regression coverage for profile then work creation, Founder initial quote handling, team counter-offer return, and Founder acceptance. Fixed Founder quote handling so the legacy creator does not appear accepted while a team/creator response is still pending. Fixed the Work List filter path waiting for the first directory request and included Cancelled in the status filter.
- Verification: Core/API/workflow tests: 33 passed, 0 failed, 1 isolated-PostgreSQL test skipped because `INFLUENCER_PGLITE_PATH` is unset. Work List pagination/filter/detailed CSV regression (51 rows): passed. `git diff --check` passed. The full legacy frontend file has failures tied to retired Creator List/Add Creator/Founder Approval UI assumptions; its new Work List regression passes.
- Scope: No permissions matrix testing, live database access, app server, push, or deployment. Permissions were excluded per request.
- Files: `backend/services/influencerCore.js`, `backend/test/influencerCore.test.js`, `backend/test/influencerFrontend.test.js`, `frontend/influencer-followup.html`, `PROJECT_BRAIN.md`, `docs/WORKLOG.md`
## 2026-11-05 - Remove obsolete creator acceptance gate from Approach
- What: New works can open Approach without first accepting the creator in the retired Creator List Decision Status flow. Rejected creators remain blocked. Updated the frontend regression to reflect the Founder-first quote flow.
- Verification: Focused frontend regression passed; `git diff --check` passed.
- Files: `frontend/influencer-followup.html`, `backend/test/influencerFrontend.test.js`, `docs/WORKLOG.md`, `PROJECT_BRAIN.md`
