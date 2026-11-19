# HTTP route inventory

Source snapshot: 2026-11-11, `backend/server.js`. This lists all **164 explicit GET/POST/PATCH/PUT/DELETE declarations**, including pages and health. Shared `app.use` middleware, static assets, Socket.IO transport and socket events are additional surfaces, described in the [README](../README.md).

The guard column records declaration-level middleware. A handler can perform additional validation, permission or ownership checks internally; `requireAuth` alone does not prove an action is unrestricted. Creator writes also use trusted Origin/Referer. Relative API shorthand in the README expands to these exact paths.

Global transport includes CORS, cookie parsing, JSON parsing, cache headers and normalized static-page gating. Uploaded fields and JSON contracts are explained by page/workflow in the README and implemented in the linked handler.

## Authentication and employee administration

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| POST | `/api/login` | Public; handleLogin validates credentials | [server.js:1815](../backend/server.js#L1815) |
| POST | `/api/auth/login` | Public; handleLogin validates credentials | [server.js:1816](../backend/server.js#L1816) |
| GET | `/api/auth/me` | requireAuth | [server.js:1818](../backend/server.js#L1818) |
| POST | `/api/auth/logout` | Handler-owned | [server.js:1822](../backend/server.js#L1822) |
| GET | `/api/admin/employees` | requireAuth, requireUserManagementAccess | [server.js:1827](../backend/server.js#L1827) |
| POST | `/api/admin/employees` | requireAuth, requireUserManagementAccess | [server.js:1910](../backend/server.js#L1910) |
| PATCH | `/api/admin/employees/:id` | requireAuth, requireUserManagementAccess | [server.js:1941](../backend/server.js#L1941) |
| POST | `/api/admin/employees/:id/reset-password` | requireAuth, requireUserManagementAccess | [server.js:1972](../backend/server.js#L1972) |
| POST | `/api/admin/employees/:id/toggle-active` | requireAuth, requireUserManagementAccess | [server.js:1990](../backend/server.js#L1990) |

## Creator profiles and works

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/creator-profiles` | requireAuth, requireInstagramCreatorViewAccess | [server.js:338](../backend/server.js#L338) |
| GET | `/api/creator-works` | requireAuth, requireInstagramCreatorViewAccess | [server.js:344](../backend/server.js#L344) |
| GET | `/api/creator-works/founder-decisions` | requireAuth, requireAdminFounderDashboardAccess | [server.js:350](../backend/server.js#L350) |
| PATCH | `/api/creator-works/:id/founder-decision` | requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin | [server.js:356](../backend/server.js#L356) |
| PATCH | `/api/creator-works/:id/team-response` | requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin | [server.js:363](../backend/server.js#L363) |
| PATCH | `/api/creator-works/:id/assignment` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:370](../backend/server.js#L370) |
| GET | `/api/creator-works/:id/history` | requireAuth, requireInstagramCreatorViewOrFounderAccess | [server.js:377](../backend/server.js#L377) |
| GET | `/api/creator-works/:id` | requireAuth, requireInstagramCreatorViewOrFounderAccess | [server.js:384](../backend/server.js#L384) |
| POST | `/api/creator-profiles` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:384](../backend/server.js#L384) |
| PATCH | `/api/creator-profiles/:id` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:391](../backend/server.js#L391) |
| GET | `/api/creator-profiles/:id` | requireAuth, requireInstagramCreatorViewAccess | [server.js:398](../backend/server.js#L398) |
| GET | `/api/creator-profiles/:id/works` | requireAuth, requireInstagramCreatorViewAccess | [server.js:405](../backend/server.js#L405) |
| GET | `/api/creator-profiles/:id/followups` | requireAuth, requireInstagramCreatorViewAccess | [server.js:412](../backend/server.js#L412) |
| POST | `/api/creator-profiles/:id/followups` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:418](../backend/server.js#L418) |
| DELETE | `/api/creator-profiles/:id/followups/:followupId` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:425](../backend/server.js#L425) |
| POST | `/api/creator-profiles/:id/works` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:432](../backend/server.js#L432) |

## Linked creator stages and legacy compatibility

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/influencers` | requireAuth, requireInstagramCreatorViewAccess | [server.js:439](../backend/server.js#L439) |
| GET | `/api/influencers/products` | requireAuth, requireInstagramCreatorViewAccess | [server.js:446](../backend/server.js#L446) |
| GET | `/api/influencers/metrics` | requireAuth, requireAdminFounderDashboardAccess | [server.js:453](../backend/server.js#L453) |
| GET | `/api/influencers/metrics/availability` | requireAuth, requireInstagramCreatorViewAccess | [server.js:460](../backend/server.js#L460) |
| GET | `/api/influencers/accepted-details/availability` | requireAuth, requireInstagramCreatorViewAccess | [server.js:467](../backend/server.js#L467) |
| GET | `/api/influencers/quotation-status/availability` | requireAuth, requireAdminFounderDashboardAccess | [server.js:474](../backend/server.js#L474) |
| GET | `/api/influencers/founder-price/availability` | requireAuth, requireAdminFounderDashboardAccess | [server.js:481](../backend/server.js#L481) |
| GET | `/api/influencers/team-negotiations/availability` | requireAuth, requireInstagramCreatorViewAccess | [server.js:488](../backend/server.js#L488) |
| GET | `/api/influencers/team-negotiations` | requireAuth, requireInstagramCreatorViewAccess | [server.js:495](../backend/server.js#L495) |
| GET | `/api/influencers/founder-approval-count` | requireAuth, requireAdminFounderDashboardAccess | [server.js:502](../backend/server.js#L502) |
| PATCH | `/api/influencers/:id/followups/:followupId/team-response` | requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin | [server.js:509](../backend/server.js#L509) |
| GET | `/api/influencers/lookup` | requireAuth, requireInstagramCreatorViewAccess | [server.js:516](../backend/server.js#L516) |
| GET | `/api/influencers/history` | requireAuth, requireInstagramCreatorViewAccess | [server.js:523](../backend/server.js#L523) |
| GET | `/api/influencers/:id` | requireAuth, requireInstagramCreatorViewAccess | [server.js:530](../backend/server.js#L530) |
| POST | `/api/influencers` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:537](../backend/server.js#L537) |
| PATCH | `/api/influencers/:id` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:544](../backend/server.js#L544) |
| PATCH | `/api/influencers/:id/approach` | requireAuth, requireInstagramCreatorApproachAccess, requireCreatorWriteOrigin | [server.js:551](../backend/server.js#L551) |
| PATCH | `/api/influencers/:id/negotiation` | requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin | [server.js:602](../backend/server.js#L602) |
| PATCH | `/api/influencers/:id/negotiation/rejection` | requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin | [server.js:609](../backend/server.js#L609) |
| PATCH | `/api/influencers/:id/negotiation/founder-confirmation` | requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin | [server.js:616](../backend/server.js#L616) |
| PATCH | `/api/influencers/:id/negotiation/founder-rejection` | requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin | [server.js:623](../backend/server.js#L623) |
| PATCH | `/api/influencers/:id/execution` | requireAuth, requireInstagramCreatorExecutionAccess, requireCreatorWriteOrigin | [server.js:630](../backend/server.js#L630) |
| PATCH | `/api/influencers/:id/payment` | requireAuth, requireInstagramCreatorPaymentAccess, requireCreatorWriteOrigin | [server.js:690](../backend/server.js#L690) |
| GET | `/api/influencers/:id/ad-rights-invoices/:entryId` | requireAuth, requireInstagramCreatorViewAccess | [server.js:757](../backend/server.js#L757) |
| GET | `/api/influencers/:id/payment-documents/:documentType` | requireAuth, requireInstagramCreatorViewAccess | [server.js:768](../backend/server.js#L768) |
| GET | `/api/influencers/:id/execution-contract` | requireAuth, requireInstagramCreatorViewAccess | [server.js:779](../backend/server.js#L779) |
| GET | `/api/influencers/:id/approach-communication/:fileId` | requireAuth, requireInstagramCreatorViewAccess | [server.js:790](../backend/server.js#L790) |
| DELETE | `/api/influencers/:id` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:801](../backend/server.js#L801) |
| PATCH | `/api/influencers/:id/metrics` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:808](../backend/server.js#L808) |
| PATCH | `/api/influencers/:id/accepted-details` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:815](../backend/server.js#L815) |
| PATCH | `/api/influencers/:id/quotation-status` | requireAuth, requireInstagramCreatorDecisionAccess, requireCreatorWriteOrigin | [server.js:822](../backend/server.js#L822) |
| PATCH | `/api/influencers/:id/followups/:followupId/founder-price` | requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin | [server.js:829](../backend/server.js#L829) |
| GET | `/api/influencers/:id/followups` | requireAuth, requireInstagramCreatorViewAccess | [server.js:836](../backend/server.js#L836) |
| POST | `/api/influencers/:id/followups` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:843](../backend/server.js#L843) |
| DELETE | `/api/influencers/:id/followups/:followupId` | requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin | [server.js:850](../backend/server.js#L850) |

## Chat and tasks

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/chat/directory` | requireAuth | [server.js:262](../backend/server.js#L262) |
| GET | `/api/chat/conversations` | requireAuth | [server.js:898](../backend/server.js#L898) |
| POST | `/api/chat/conversations/direct` | requireAuth | [server.js:910](../backend/server.js#L910) |
| POST | `/api/chat/conversations/group` | requireAuth | [server.js:924](../backend/server.js#L924) |
| POST | `/api/chat/conversations/:id/members` | requireAuth | [server.js:937](../backend/server.js#L937) |
| DELETE | `/api/chat/conversations/:id/members/:userId` | requireAuth | [server.js:949](../backend/server.js#L949) |
| POST | `/api/chat/conversations/:id/leave` | requireAuth | [server.js:959](../backend/server.js#L959) |
| GET | `/api/chat/conversations/:id/members` | requireAuth | [server.js:969](../backend/server.js#L969) |
| DELETE | `/api/chat/conversations/:id` | requireAuth | [server.js:980](../backend/server.js#L980) |
| GET | `/api/chat/threads/:id` | requireAuth | [server.js:989](../backend/server.js#L989) |
| GET | `/api/chat/unread-count` | requireAuth | [server.js:1004](../backend/server.js#L1004) |
| POST | `/api/chat/conversations/:id/read` | requireAuth | [server.js:1013](../backend/server.js#L1013) |
| GET | `/api/chat/tasks` | requireAuth | [server.js:1022](../backend/server.js#L1022) |
| POST | `/api/chat/messages` | requireAuth | [server.js:1035](../backend/server.js#L1035) |
| GET | `/api/chat/order-search` | requireAuth | [server.js:1050](../backend/server.js#L1050) |
| POST | `/api/chat/messages/attachment` | requireAuth | [server.js:1092](../backend/server.js#L1092) |
| POST | `/api/chat/tasks` | requireAuth | [server.js:1139](../backend/server.js#L1139) |
| POST | `/api/chat/tasks/attachment` | requireAuth | [server.js:1161](../backend/server.js#L1161) |
| PATCH | `/api/chat/tasks/:id/complete` | requireAuth | [server.js:1211](../backend/server.js#L1211) |
| POST | `/api/chat/tasks/:id/acknowledge` | requireAuth | [server.js:1223](../backend/server.js#L1223) |

## Imports and synchronization

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/sync-status` | requireAuth, requireUploadAccess | [server.js:2021](../backend/server.js#L2021) |
| GET | `/api/shadowfax/unmapped-statuses` | requireAuth, requireUploadAccess | [server.js:2034](../backend/server.js#L2034) |
| POST | `/api/upload` | requireAuth, requireUploadAccess | [server.js:2053](../backend/server.js#L2053) |
| POST | `/api/sync-shopify` | requireAuth, requireUploadAccess | [server.js:2133](../backend/server.js#L2133) |
| POST | `/api/internal/sync-shopify-customers` | requireCronAuth | [server.js:2241](../backend/server.js#L2241) |
| POST | `/api/internal/sync-uniware` | requireCronAuth | [server.js:2320](../backend/server.js#L2320) |
| POST | `/api/sync-uniware` | requireAuth, requireUploadAccess | [server.js:2321](../backend/server.js#L2321) |

## ABC and Repeat Customers

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/abc/orders` | requireAuth, requireAbcWorkspaceAccess | [server.js:3724](../backend/server.js#L3724) |
| POST | `/api/abc/assign-ticket` | requireAuth, requireAbcWorkspaceAccess | [server.js:3816](../backend/server.js#L3816) |
| POST | `/api/abc/unassign-ticket` | requireAuth, requireAbcWorkspaceAccess | [server.js:3834](../backend/server.js#L3834) |
| POST | `/api/abc/save` | requireAuth | [server.js:3852](../backend/server.js#L3852) |
| POST | `/api/abc/delete` | requireAuth, requireRemarkDeleteAccess | [server.js:3926](../backend/server.js#L3926) |
| GET | `/api/repeat-customers/orders` | requireAuth, requireAbcWorkspaceAccess | [server.js:3990](../backend/server.js#L3990) |
| POST | `/api/repeat-customers/assign-ticket` | requireAuth | [server.js:4014](../backend/server.js#L4014) |
| POST | `/api/repeat-customers/unassign-ticket` | requireAuth | [server.js:4031](../backend/server.js#L4031) |
| POST | `/api/repeat-customers/save` | requireAuth | [server.js:4048](../backend/server.js#L4048) |
| POST | `/api/repeat-customers/delete` | requireAuth, requireRemarkDeleteAccess | [server.js:4110](../backend/server.js#L4110) |
| GET | `/api/abc-workspace/logs/:leadId` | requireAuth, requireAbcWorkspaceAccess | [server.js:5400](../backend/server.js#L5400) |

## COD

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/cod-confirmation/orders` | requireAuth, requireCodWorkspaceAccess | [server.js:4131](../backend/server.js#L4131) |
| GET | `/api/cod-confirmation/export` | requireAuth, requireCodWorkspaceAccess | [server.js:4172](../backend/server.js#L4172) |
| POST | `/api/cod-confirmation/assign-ticket` | requireAuth | [server.js:4214](../backend/server.js#L4214) |
| POST | `/api/cod-confirmation/unassign-ticket` | requireAuth | [server.js:4233](../backend/server.js#L4233) |
| POST | `/api/cod-confirmation/save` | requireAuth | [server.js:4251](../backend/server.js#L4251) |
| POST | `/api/cod-confirmation/retry-save` | requireAuth | [server.js:4331](../backend/server.js#L4331) |
| POST | `/api/cod-confirmation/delete` | requireAuth, requireRemarkDeleteAccess | [server.js:4373](../backend/server.js#L4373) |

## OPS

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/ops-workspace/orders` | requireAuth, requireOpsWorkspaceAccess | [server.js:4469](../backend/server.js#L4469) |
| GET | `/api/ops-workspace/export` | requireAuth, requireOpsWorkspaceAccess | [server.js:4597](../backend/server.js#L4597) |
| GET | `/api/ops-workspace/import-template` | requireAuth, requireOpsWorkspaceAccess | [server.js:4660](../backend/server.js#L4660) |
| POST | `/api/ops-workspace/import` | requireAuth, requireOpsWorkspaceAccess | [server.js:4680](../backend/server.js#L4680) |
| POST | `/api/ops-workspace/bulk-action` | requireAuth, requireOpsWorkspaceAccess | [server.js:4928](../backend/server.js#L4928) |
| POST | `/api/ops-workspace/assign-ticket` | requireAuth, requireOpsWorkspaceAccess | [server.js:5043](../backend/server.js#L5043) |
| POST | `/api/ops-workspace/unassign-ticket` | requireAuth, requireOpsWorkspaceAccess | [server.js:5091](../backend/server.js#L5091) |
| POST | `/api/ops-workspace/remark` | requireAuth, requireOpsWorkspaceAccess | [server.js:5143](../backend/server.js#L5143) |

## Delivery and CS

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/workspace/orders` | requireAuth, requireNdrOfdRtoAccess | [server.js:5194](../backend/server.js#L5194) |
| GET | `/api/workspace/export` | requireAuth, requireNdrOfdRtoAccess | [server.js:5251](../backend/server.js#L5251) |
| POST | `/api/workspace/assign-ticket` | requireAuth, requireNdrOfdRtoAccess | [server.js:5293](../backend/server.js#L5293) |
| POST | `/api/workspace/unassign-ticket` | requireAuth, requireNdrOfdRtoAccess | [server.js:5329](../backend/server.js#L5329) |
| GET | `/api/workspace/logs/:orderId` | requireAuth, requireNdrOfdRtoAccess | [server.js:5365](../backend/server.js#L5365) |
| POST | `/api/workspace/save` | requireAuth, requireNdrOfdRtoAccess | [server.js:5578](../backend/server.js#L5578) |
| GET | `/api/cs-workspace/orders` | requireAuth, requireCsWorkspaceAccess | [server.js:5748](../backend/server.js#L5748) |
| GET | `/api/cs-workspace/export` | requireAuth, requireCsWorkspaceAccess | [server.js:5775](../backend/server.js#L5775) |
| POST | `/api/cs-workspace/assign-ticket` | requireAuth, requireCsWorkspaceAccess | [server.js:5814](../backend/server.js#L5814) |
| POST | `/api/cs-workspace/unassign-ticket` | requireAuth, requireCsWorkspaceAccess | [server.js:5848](../backend/server.js#L5848) |
| POST | `/api/cs-workspace/save` | requireAuth, requireCsWorkspaceAccess | [server.js:5885](../backend/server.js#L5885) |
| DELETE | `/api/workspace/actions/:actionId` | requireAuth, requireRemarkDeleteAccess | [server.js:5969](../backend/server.js#L5969) |

## Reports, teams and incentives

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/reports/agents` | requireAuth, requireAnyReportAccess | [server.js:6534](../backend/server.js#L6534) |
| GET | `/api/team-performance/dashboard` | requireAuth, requireTeamPerformanceAccess | [server.js:6558](../backend/server.js#L6558) |
| POST | `/api/team-performance/assignments` | requireAuth, requireTeamPerformanceOrFounderAccess | [server.js:6588](../backend/server.js#L6588) |
| PATCH | `/api/team-performance/assignments/:id` | requireAuth, requireTeamPerformanceOrFounderAccess | [server.js:6672](../backend/server.js#L6672) |
| DELETE | `/api/team-performance/assignments/:id` | requireAuth, requireTeamPerformanceOrFounderAccess | [server.js:6713](../backend/server.js#L6713) |
| GET | `/api/incentive-engine/settings` | requireAuth, requireFounderDashboardAccess | [server.js:6733](../backend/server.js#L6733) |
| POST | `/api/incentive-engine/settings` | requireAuth, requireFounderDashboardAccess | [server.js:6743](../backend/server.js#L6743) |
| GET | `/api/incentive-engine/agents` | requireAuth, requireFounderDashboardAccess | [server.js:6775](../backend/server.js#L6775) |
| GET | `/api/incentive-engine/report` | requireAuth, requireFounderDashboardAccess | [server.js:6789](../backend/server.js#L6789) |
| GET | `/api/reports/operations-summary` | requireAuth, requireAnyReportAccess | [server.js:6859](../backend/server.js#L6859) |
| GET | `/api/reports/agent-performance` | requireAuth, requireOpsReportAccess | [server.js:6892](../backend/server.js#L6892) |
| GET | `/api/reports/recent-transitions` | requireAuth, requireOfdNdrRtoReportAccess | [server.js:6942](../backend/server.js#L6942) |
| GET | `/api/reports/operations` | requireAuth, requireOpsReportAccess | [server.js:6985](../backend/server.js#L6985) |
| GET | `/api/reports/cod-team` | requireAuth, requireCodReportAccess | [server.js:7031](../backend/server.js#L7031) |
| GET | `/api/reports/abc-team` | requireAuth, requireAbcReportAccess | [server.js:7091](../backend/server.js#L7091) |
| GET | `/api/reports/ops-team` | requireAuth, requireOpsReportAccess | [server.js:7151](../backend/server.js#L7151) |
| GET | `/api/reports/ofd-ndr-rto` | requireAuth, requireOfdNdrRtoReportAccess | [server.js:7211](../backend/server.js#L7211) |
| GET | `/api/reports/ndr-work-export` | requireAuth, requireOfdNdrRtoReportAccess | [server.js:7716](../backend/server.js#L7716) |

## Founder business dashboard

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/api/founder/orders` | requireAuth, requireFounderDashboardAccess | [server.js:7272](../backend/server.js#L7272) |
| GET | `/api/founder/products` | requireAuth, requireFounderDashboardAccess | [server.js:7334](../backend/server.js#L7334) |
| GET | `/api/founder/customers` | requireAuth, requireFounderDashboardAccess | [server.js:7397](../backend/server.js#L7397) |
| GET | `/api/founder/monthly-inputs` | requireAuth, requireFounderDashboardAccess | [server.js:7458](../backend/server.js#L7458) |
| GET | `/api/founder/pnl` | requireAuth, requireFounderDashboardAccess | [server.js:7479](../backend/server.js#L7479) |
| GET | `/api/founder/marketing` | requireAuth, requireFounderDashboardAccess | [server.js:7510](../backend/server.js#L7510) |
| POST | `/api/founder/monthly-inputs` | requireAuth, requireFounderDashboardAccess | [server.js:7582](../backend/server.js#L7582) |
| GET | `/api/founder/orders/targets/history` | requireAuth, requireFounderDashboardAccess | [server.js:7621](../backend/server.js#L7621) |
| POST | `/api/founder/orders/targets` | requireAuth, requireFounderDashboardAccess | [server.js:7643](../backend/server.js#L7643) |

## Pages and health

| Method | Path | Declaration guard(s) | Source |
| --- | --- | --- | --- |
| GET | `/` | Public login page | [server.js:1236](../backend/server.js#L1236) |
| GET | `/login.html` | Public login page | [server.js:1288](../backend/server.js#L1288) |
| GET | `/index.html` | requirePageAuth | [server.js:1290](../backend/server.js#L1290) |
| GET | `/work.html` | requirePageAuth, requirePagePermission("ndrOfdRtoAccess") | [server.js:1292](../backend/server.js#L1292) |
| GET | `/ops-workspace.html` | requirePageAuth, requirePagePermission("opsWorkspaceAccess") | [server.js:1294](../backend/server.js#L1294) |
| GET | `/cod-confirmation.html` | requirePageAuth, requirePagePermission("codWorkspaceAccess") | [server.js:1296](../backend/server.js#L1296) |
| GET | `/abc-workspace.html` | requirePageAuth, requirePagePermission("abcWorkspaceAccess") | [server.js:1298](../backend/server.js#L1298) |
| GET | `/cs-workspace.html` | requirePageAuth, requirePagePermission("csWorkspaceAccess") | [server.js:1300](../backend/server.js#L1300) |
| GET | `/report.html` | requirePageAuth | [server.js:1302](../backend/server.js#L1302) |
| GET | `/influencer-followup.html` | requirePageAuth, requirePagePermission("instagramCreatorPageAccess") | [server.js:1304](../backend/server.js#L1304) |
| GET | `/founder-dashboard.html` | requirePageAuth, requirePageFounderDashboardAccess | [server.js:1306](../backend/server.js#L1306) |
| GET | `/users.html` | requirePageAuth | [server.js:1308](../backend/server.js#L1308) |
| GET | `/health` | Public liveness | [server.js:1548](../backend/server.js#L1548) |

## Guard interpretation

- `requireAuth`: valid cookie JWT and current active employee.
- `requirePageAuth`: page session validation and Creator-only redirect behavior.
- `requirePagePermission(...)`: ordinary page-specific capability.
- `requireFounderDashboardAccess` / `requirePageFounderDashboardAccess`: effective business Founder permission, including explicit NON_ADMIN grants.
- `requireAdminFounderDashboardAccess`: ADMIN role for Creator Founder decisions.
- Creator View/Edit/stage guards: visibility plus explicit appropriate capability.
- `requireCreatorWriteOrigin`: same-site/configured Origin/Referer validation.
- `requireCronAuth`: Bearer `CRON_SECRET`, independent of browser session.
- Other named guards correspond to employee capabilities; see [auth model](../README.md#authentication-and-permissions).

For exact business validation, request fields, transactional boundaries and response semantics, follow the source handler and service/RPC it invokes. This inventory does not assert deployment or live schema readiness.

