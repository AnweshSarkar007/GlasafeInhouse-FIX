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

## 2026-09-03 - Fix undefined workspace role metadata
- What: Fixed the NDR/OFD/RTO save route using an undefined `role` variable after role-based access checks were removed. The authenticated role is now passed only as audit metadata, while access remains permission-based.
- Files: `backend/server.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `git diff --check`; `npm.cmd test` (58 passing).
- Commit(s): not committed

## 2026-09-03 - Fix NDR remark save scope error
- What: Fixed the NDR/OFD/RTO Save handler referencing a local permission variable from `applyUserAccess()`. Shared current-case edit access is now calculated by a helper used by both UI state and save logic.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`; `npm.cmd test` (58 passing).
- Commit(s): not committed

## 2026-09-03 - Remove remaining one-time and ad-hoc SQL
- What: Removed six tracked SQL files that were either already-applied employee permission migrations or standalone delivered-order/Delhivery investigation queries. Live schema, RPC, view, and helper definitions remain.
- Files: `backend/sql/add_employee_feature_access.sql`, `backend/sql/add_employee_report_tags.sql`, `backend/sql/delivered_orders_city_wise.sql`, `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: SQL inventory reviewed against `CLAUDE.md` and code references; `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Remove one-time permission SQL scripts
- What: Removed the three untracked, manually applied permission/role rollout SQL scripts. The tracked live RPC, table, view, and helper definitions remain in `backend/sql/`.
- Files: `backend/sql/add_employee_c2p_and_cs_tags.sql`, `backend/sql/add_granular_permissions.sql`, `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL inventory reviewed against `CLAUDE.md`; `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Remove legacy NDR role gates
- What: Removed CS/OPS role-based gating from the NDR/OFD/RTO frontend and workspace save route. Remark editing, RTO controls, and editable fields now depend on NDR/OFD/RTO access plus assignment ownership only.
- Files: `frontend/work.html`, `backend/server.js`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; inline frontend script syntax checked; `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Restore NDR remark access for non-admin users
- What: Updated the NDR/OFD/RTO frontend to recognize the current `NON_ADMIN` role instead of the removed `CS`/`OPS` roles. Users with NDR/OFD/RTO access can now see and edit the remark form after claiming a case, including RTO controls where applicable.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Align CS Tags column
- What: Added an explicit width for the CS Tags column so values such as `CS_RimiB` remain under CS Tags instead of visually shifting below Upload Portal.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Stabilize Upload Portal column
- What: Added explicit sizing, centered alignment, and no-wrap handling to Upload Portal status cells so badge values stay clean and consistent across employee rows.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`.
- Commit(s): not committed

## 2026-09-03 - Compact user management layout
- What: Removed the employee table's forced desktop width and added compact wrapping plus responsive employee cards so the User Management page does not create sideways page scrolling. Kept all employee fields and made the create/edit dialog fit within the viewport with internal scrolling.
- Files: `frontend/users.html`, `docs/WORKLOG.md`
- Verification: Inline frontend script syntax checked; `git diff --check`; browser verification attempted but unavailable because the browser runtime rejected the current sandbox metadata.
- Commit(s): not committed

## 2026-09-03 - Correct role migration order
- What: Fixed the role migration sequence so the legacy constraint is dropped, non-admin rows are converted, and the new `ADMIN` / `NON_ADMIN` constraint is added only after the data is valid.
- Files: `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL ordering reviewed; database execution remains manual.
- Commit(s): not committed

## 2026-09-03 - Update role database constraint
- What: Updated the manual role-normalization SQL to replace the legacy `employee_users_user_role_check` constraint with the canonical `ADMIN` / `NON_ADMIN` values before converting existing `CS`/`OPS` rows.
- Files: `backend/sql/normalize_employee_roles.sql`, `docs/WORKLOG.md`
- Verification: SQL reviewed for correct constraint ordering; no database execution performed by the agent.
- Commit(s): not committed

## 2026-09-03 - Simplify employee roles
- What: Reduced the employee role model to `ADMIN` and `NON_ADMIN` (shown as “Non-Admin”), while keeping designation independently editable. Legacy `CS`/`OPS` values are normalized during rollout and no longer determine workspace edit scope.
- Files: `backend/server.js`, `backend/scripts/manage-user.js`, `backend/sql/normalize_employee_roles.sql`, `frontend/users.html`, `docs/WORKLOG.md`
- Verification: `node --check backend/server.js`; `node --check backend/scripts/manage-user.js`; `git diff --check`
- Commit(s): not committed

## 2026-09-02 - Add cohort cancellation breakdowns
- What: Extended exclusive cancellation segmentation to COD, Prepaid, and Partially Paid performance cards. Each cohort now exposes its own priority-ordered breakdown with percentages based on that cohort's cancelled count, independent expansion state, and zero-safe rendering.
- Files: `backend/sql/founder_dashboard_orders.sql`, `frontend/founder-dashboard.html`, `backend/test/founderCancellationBreakdown.test.js`, `backend/scripts/test-founder-ui.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node scripts/test-founder-ui.js`; `npm.cmd test` (58 passing); frontend inline-script syntax check; `node --check scripts/test-founder-ui.js`; `git diff --check`
- Commit(s): not committed

## 2026-09-02 - Add safe Founder cancellation UI harness
- What: Added a jsdom-only manual harness for the Founder cancellation breakdown, covering native button structure, mouse expansion, refreshed values, expansion preservation, and zero-safe 0.00% output without network or database access.
- Files: `backend/scripts/test-founder-ui.js`, `CLAUDE.md`, `docs/WORKLOG.md`
- Verification: `node scripts/test-founder-ui.js` passed three consecutive runs; `npm.cmd test` (58 passing); frontend syntax check; `git diff --check`
- Commit(s): not committed

## 2026-09-02 - Add exclusive founder cancellation breakdown
- What: Added exact-token Customer_Cancelled and Pincode_Nonfunctional report-fact flags and exposed mutually exclusive, RTO-excluding cancellation buckets in the Founder Orders dashboard. Added a keyboard-accessible expandable Overall Cancelled card with priority ordering, zero-safe percentages, and refresh-preserved expansion.
- Files: `backend/sql/report/report_order_facts.sql`, `backend/sql/founder_dashboard_orders.sql`, `backend/test/founderCancellationBreakdown.test.js`, `frontend/founder-dashboard.html`, `docs/WORKLOG.md`
- Verification: `npm.cmd --prefix backend test` (58 passing); frontend inline-script syntax check; `git diff --check`; browser connector could not initialize due missing sandbox metadata; Supabase SQL application/backfill and live API checks remain pending.
- Commit(s): not committed

## 2026-09-01 - Support asterisk SKU quantities in Founder products
- What: Updated Founder product line-item parsing to recognize both `x` and `*` quantity separators, so entries such as `GLS-CG-201*2` are parsed as SKU `GLS-CG-201` with quantity 2.
- Files: `backend/sql/founder_dashboard_products.sql`, `docs/WORKLOG.md`
- Verification: Inspected the updated regexp; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Update Dispatch payout tiers
- What: Updated Dispatch OPS rewards to below 90% = ₹0, 90–95% = 50%/₹1,000, 95–98% = 70%/₹1,400, and 98%+ = 100%/₹2,000. May now pays ₹1,000 per person; OPS total is ₹9,000 and grand payable total is ₹91,448.55.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom Dispatch payout and total check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Correct below-90 Dispatch eligibility
- What: Applied the clarified Dispatch rule that rates below 90% receive no incentive. April’s 88.69% is now ₹0 per person; May remains ₹1,400 and June ₹2,000 per person. Updated OPS total to ₹10,200 and grand payable total to ₹92,648.55.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom Dispatch payout and total check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Replace diagram charts with Dispatch table
- What: Hid the SVG diagram charts and added a Dispatch OPS calculation table matching the ABC and COD table format, with each person’s monthly pickup rate and payout.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom table/visibility/content check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Add ABC and COD payout charts
- What: Added compact ABC direct-payout and COD direct-C2P payout charts for April–June, with each team member represented and the existing tables retained for exact figures.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom chart/label/value check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Add Dispatch OPS payout chart
- What: Added a compact monthly chart for Anal Kanti Roy, Sujit Mahanta, and Nishant Singh showing the April–June pickup rates and per-person payouts.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom chart/label/value check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Simplify incentive section labels
- What: Removed the generic “Earlier-quarter rules applied” heading and labeled the main sections ABC, DISPATCH OPS, and COD, with a separate payable summary retained for totals.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom heading/content check; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Apply progressive ABC incentive bands
- What: Corrected ABC from whole-sale slab rates to progressive bands: ₹225,000 at 2%, next ₹100,000 at 3%, next ₹125,000 at 4%, and the balance above ₹450,000 at 5%. Full generated incentives are paid directly with no pool; ABC quarter total is ₹79,808.55 and grand payable total is ₹97,748.55 after the corrected Dispatch tiers.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Integer-paise arithmetic reconciliation; jsdom structure and key-value checks; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Remove ABC pool and use carrier pickup matching
- What: Removed ABC pooling so each agent receives their full generated amount directly. Recalculated April–June Dispatch using Shopify creation time, Delhivery pickup date first, and Shiprocket pickup fallback; unmatched orders were excluded.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live Shopify/Delhivery/Shiprocket match; jsdom structure and key-value checks; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Recalculate dispatch pickup rate
- What: Recalculated April–June Dispatch performance using non-cancelled orders picked up within 48 hours of order creation divided by non-cancelled orders created. The revised monthly rates are April 1.96%, May 1.94%, and June 0.18%; OPS payout remains ₹0 per person each month.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live `report_order_facts` query with IST month boundaries; jsdom structure and key-value checks; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Increase incentive sheet print readability
- What: Increased the print font sizes, cell padding, headings, and signature spacing after the compact A4 layout left excess white space. The sheet remains configured for one portrait A4 page.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom structure and key-value checks; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Compact April-June incentive sheet
- What: Removed duplicate printed content, reduced wide calculation tables, and tightened print spacing so the April-June statement is designed to fit one portrait A4 page while retaining all audit figures and the Director signature area.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom structure and key-value checks; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Add director signature field
- What: Added a dedicated Director's Signature line with name and date fields below the April–June incentive summary, and relabeled the COD C2P column as a direct payout.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: jsdom check confirmed the signature block, label, direct-C2P header, Sweta row, and revised total; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Correct April–June incentive statement
- What: Added Sweta Thapa to the April–June ABC roster and recalculated the three-person pool shares and quarterly totals. Updated COD so RTO-tier eligibility affects only the tier payout while C2P is paid directly even when the RTO criteria are not met.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only Sweta ABC report lookup for April–June 2026; jsdom structure and arithmetic reconciliation; `git diff --check`
- Commit(s): not committed

## 2026-08-31 - Add April–June incentive statement
- What: Added a print-ready A4 HTML statement for the April–June 2026 earlier-quarter incentive programme, including the pool-based ABC rules, dispatch-only OPS results, COD eligibility results, per-person monthly calculations, and quarter totals. The calculation was reconciled against live ABC Team, Team Performance, COD Team, and Founder Dashboard report data; the existing July–September rule sheet was left unchanged.
- Files: `incentive-apr-may-jun-2026-print.html`, `docs/WORKLOG.md`
- Verification: Read-only live report pull for April–June 2026; jsdom HTML structure and integer-paise reconciliation; `npm.cmd test` (55 passing); `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Exclude Shopify rows marked Delhivery
- What: Added an explicit Shopify `delivery_partner` exclusion to the non-Delhivery order query so returned records cannot have a partner value containing `DELHIVERY`.
- Files: `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: Confirmed case-insensitive partner exclusion plus the existing no-matching-Delhivery-record check; `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Add non-Delhivery order query
- What: Added a query that returns the latest Shopify order number, AWB, and final status for orders with no matching Delhivery shipment record, scoped from December through today.
- Files: `backend/sql/orders_not_through_delhivery.sql`, `docs/WORKLOG.md`
- Verification: Matched Shopify field selection and latest-row ordering to `update_master_orders.sql`; `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Correct hour-wise IST conversion
- What: Corrected the hour-wise delivered-order query after verifying live data showed `order_date` is a UTC `timestamptz`. The query now performs one direct UTC-to-Asia/Kolkata conversion instead of double-converting the timestamp.
- Files: `backend/sql/delivered_orders_hour_wise.sql`, `docs/WORKLOG.md`
- Verification: Read-only Supabase sample comparison of `order_date` and `order_date_ist`; `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Align delivered counts with Founder Office reconciliation
- What: Updated the date-wise, hour-wise, and city-wise queries so delivered count means total orders created minus cancelled and RTO orders, matching the Founder Office example. The explicit current delivery flag is no longer required.
- Files: `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/delivered_orders_city_wise.sql`, `docs/WORKLOG.md`
- Verification: Checked the 120 minus 10 cancelled minus 10 RTO rule against all three standalone queries; `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Split delivered order queries by breakdown
- What: Split the delivered-order SQL into three independently runnable queries for date-wise, hour-wise, and city-wise counts.
- Files: `backend/sql/delivered_orders_date_wise.sql`, `backend/sql/delivered_orders_hour_wise.sql`, `backend/sql/delivered_orders_city_wise.sql`, `docs/WORKLOG.md`
- Verification: Confirmed each file is standalone and retains the Founder Dashboard delivery predicates; `git diff --check`
- Commit(s): not committed

## 2026-08-29 - Add Founder-style delivered order breakdown query
- What: Added a Supabase SQL query for delivered-order counts city-wise, day-wise, and hour-wise from December through today. It uses the Founder Dashboard delivery rule and IST order-created date/time buckets.
- Files: `backend/sql/delivered_orders_city_day_hour.sql`, `docs/WORKLOG.md`
- Verification: Read-only comparison against `founder_dashboard_orders.sql`, `founder_dashboard_pnl.sql`, and `founder_dashboard_products.sql`; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Move CS agent identity into update form
- What: Moved the CS Agent Name chip from above Remark History into the CS update/action form, matching the ABC and other workspace layouts.
- Files: `frontend/cs-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; targeted identity/history placement scan; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Move ABC agent identity into update form
- What: Moved the ABC Agent Name chip out of the Remark History block and into each Call Outcome form, so it no longer appears above the saved remarks section.
- Files: `frontend/abc-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Remove remaining CS update wording
- What: Renamed the remaining CS Update eyebrow to Update so all workspace update surfaces use the same neutral naming and Remark History heading.
- Files: `frontend/cs-workspace.html`, `docs/WORKLOG.md`
- Verification: targeted source scan; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Standardize unified update fields
- What: Reworked the NDR/OFD/RTO ticket form to one visible Update surface with Agent Name, Remark, and Note fields; removed the separate CS/OPS presentation while retaining role-specific persistence behind the scenes.
- Files: `frontend/work.html`, `frontend/js/premium-ux.js`, `frontend/ops-workspace.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Unify ticket update surface
- What: Removed the separate CS Update and OPS Update presentation from `work.html`; both role-specific field groups now live under one Update surface and shared identity context.
- Files: `frontend/work.html`, `docs/WORKLOG.md`
- Verification: Inline HTML script compilation; `git diff --check`
- Commit(s): not committed

## 2026-08-27 - Granular feature access and workspace remark foundations
- What: Added explicit Team Performance, Incentive Engine, and Founder Dashboard access flags across auth, employee management, navigation, and protected routes; added the manual schema/backfill SQL. Added shared remark/history helpers, OPS remark-vs-notes persistence with OPS audit logging, ABC lead history route, identity chips, and cache-bust updates.
- Files: `backend/server.js`, `backend/sql/add_employee_feature_access.sql`, `frontend/users.html`, `frontend/report.html`, `frontend/js/helpers.js`, `frontend/js/premium-ux.js`, `frontend/css/workspace-theme.css`, workspace HTML pages
- Verification: `node --check backend/server.js`; `node --check frontend/js/premium-ux.js`; `node --check frontend/js/helpers.js`; `npm.cmd test` (55 passing); `git diff --check`
- Commit(s): not committed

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
