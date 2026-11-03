# Glasafe Operations Portal

Glasafe Operations Portal is an internal operations platform for Glasafe, a D2C e-commerce business. It combines order operations, customer-service workflows, reporting, employee administration, real-time chat, and Instagram creator partnership management in one authenticated web application.

The application is a single Express service. `backend/server.js` serves the JSON API, Socket.IO, and the static multi-page frontend in `frontend/`. Supabase provides Postgres and private file storage.

## Current branch highlight: Instagram Creator Follow-ups

The Creator Follow-ups workspace at `/influencer-followup.html` now covers the creator journey from profile creation through Approach, Negotiation, Founder approval, Execution, and Payment.

### Access and navigation

- The entire Creator Follow-ups page requires `instagram_creator_access` on the signed-in employee record.
- Creator writes are also protected by authenticated backend middleware and trusted Origin/Referer checks.
- `Founder Approval` and `Accepted Deals` are visible only to Admin users.
- `Add Creator`, `Creator List`, `Founder Approval`, `Accepted Deals`, and `Declined` appear in one full-width row outside the partnership heading card.
- Creator List, Founder Approval, and Accepted Deals cannot remain open together. Opening one closes the other.
- Active list/deal buttons use a dark state; inactive buttons remain white.
- The `Declined` hero button is currently a visual placeholder. Declined creator decisions remain available through the existing creator-status data.

### Add and edit creator

The creator form supports:

- Creator Handled By, selected from active employees.
- Creator Name.
- Instagram Profile URL and Instagram Username.
- Creator Team: Social or Performance in the UI; existing Supabase values remain `SOCIAL` or `MARKETING` for compatibility.
- Contact Number and Email.
- Optional Manager Contact Number and Manager Email.
- Content Category: Lifestyle, Fashion & Beauty, Travel, Fitness & Wellness, Food, or Family & Parenting.
- Content Language: English, Hindi, Bengali, or a custom value.
- Previously Worked boolean.
- Followers Count.

Highest Reel Views, Audience Location, and the original first-conversation section remain mounted for compatibility but are hidden from the simplified form. Existing creators can be edited, and the Edit dialog contains a delete action with confirmation.

### Creator List

The clean list shows:

- Creator name linked to the Instagram profile.
- Instagram username.
- Handled By.
- Saved At.
- Approach, Negotiation, Execution, and Payment stage controls.
- Edit action.
- Download Forms action, which opens a creator-specific print preview containing the profile, all workflow forms, and follow-up history; the browser can print or save it as PDF.

Stage controls start as red crossed circles and become completed indicators as the corresponding stage is saved. Creator data rows use 14px typography. The Creator List is global across Social and Performance and paginated in pages of 10. The Social and Performance Team Dashboard views use their corresponding team scope.

### Workflow rules

The stage order is enforced:

```text
Approach -> Negotiation -> Founder confirmation -> Execution -> Payment
```

- Negotiation cannot open until Approach is complete.
- Execution cannot open until the Founder confirms the negotiated rate.
- Payment cannot open until Execution is saved.
- Fixed-position arrows move backward and forward between available stages.
- Unavailable forward arrows remain visible but are faded and non-clickable.
- Completed Approach, Negotiation, and Execution stages reopen with their saved information visible and read-only.

### Approach

Approach is persisted on the existing creator row and contains:

- Concept of Idea.
- Concept Link.
- Script Link.
- Optional Remarks.
- Approach Date.
- Approached Via: Whatsapp, Call, or Email.
- First Quote table.

The First Quote requires Video 1 cost. Additional videos and Ad Rights records are optional and can be added when needed. Video Total and Ad Rights Total are calculated inside the table, and `Quotation` is their sum. The backend recalculates and validates these amounts before saving. The save timestamp is stored automatically.

### Negotiation

The Negotiation form displays First Quote, Highest Closing Rate, and Negotiated Rate in one row.

- Highest Closing Rate is fixed at 30% of the First Quote.
- `OK to Proceed` is available when the negotiated rate is within the limit.
- An above-limit rate exposes `Send Request to Anshul Sir` and `Renegotiate`.
- Re-negotiation adds quotation rounds to one continuous negotiation-history table.
- Each round supports Accepted, Re-Negotiate, or Send to Anshul Sir as applicable.
- Rejected quotation-round controls were removed.
- An in-range rate below both the 30% Highest Closing Rate and ₹15,000 is accepted by the team immediately and unlocks Execution; rates at or above either threshold remain in the Founder Approval flow.
- Negotiation rounds, the accepted quotation number/price, decision state, completion state, and save time persist in Supabase.

### Ongoing Deal and Founder approval

Founder Approval is the Admin approval queue. It shows:

- Creator and Instagram account.
- Team and handler.
- First Quote and the 30% limit.
- Accepted Rate and Accepted Stage.
- Request timestamp and status.
- Founder actions.

Rates at or below the 30% limit are green; above-limit requests are red. A spaced information icon beside the accepted rate displays the full negotiation history on hover or keyboard focus, for example Initial Negotiated Rate, later re-negotiated quotations, and the accepted quotation.

Admin actions:

- Accept confirms the shown quotation and unlocks Execution.
- Reject clears the pending Founder approval and returns the creator to Negotiation.
- Above-limit requests sent to Anshul Sir use the same approval queue and actions.

### Accepted Deals

Accepted Deals is an Admin-only view using the same table structure as Ongoing Deal. It contains Founder-confirmed negotiations and preserves the creator, pricing, accepted-stage, request, and history information.

### Execution

Execution is connected to Supabase and is bound to the creator whose Execution control was selected. It contains:

- Read-only Date of Negotiation Close, taken from Founder confirmation.
- Signed contract upload (`.jpg`, `.jpeg`, `.png`, `.pdf`, or `.docx`, up to 20 MB).
- Products to Dispatch loaded from `public.product_map_items.component_name` with current `db_price` values.
- Multiple product rows and a quantity for each product.
- Tracking Link (optional; can be added later).
- Dispatch Date.
- Product Reached Date.
- Execution Link.
- Execution Date (optional; can be added later).
- Product Cost, calculated as the sum of each selected product's `db_price × quantity`.
- Creator Cost, derived exclusively from `accepted_quotation_price`.
- Delivery Cost (optional and editable later).
- Total Cost to Company = Product Cost + Creator Cost + Delivery Cost.
- Advance.
- Remaining = Creator Cost - Advance.

Advance must be lower than Creator Cost. The backend derives Creator Cost, Total Cost to Company, and Remaining rather than trusting duplicate browser values. Saved Execution records reopen read-only, and the Execution stage changes to completed.

Contract files are uploaded to the Supabase Storage bucket configured by `CREATOR_CONTRACT_BUCKET`; if it is not set, the app uses `CHAT_ATTACHMENT_BUCKET`. Objects are stored under `creator-execution-contracts/`, while the creator row stores the object path and original filename.

### Payment

Payment is persisted through the protected `PATCH /api/influencers/:id/payment` endpoint. It contains:

- Signed Contract is reused from Execution; Payment does not upload a second contract.
- Date of Contract.
- Free-text Payment Terms.
- Read-only Creator Quotation.
- Date of Advance.
- Read-only Amount Paid (Advance), sourced from saved Execution advance.
- Date of Payment (Unpaid).
- Read-only Unpaid Balance, sourced from saved Execution remaining.
- Invoice upload.
- Optional AD Rights Rate and Number of Months inputs. The read-only Total AD Rights Amount is calculated as Rate × Months and saved as one text value such as `100*12=1200` in `public.influencers.payment_ad_rights`.

Only the invoice is uploaded from Payment to the private creator contract bucket; the signed contract remains the Execution object. Contract date, payment terms, unpaid-payment date, and the optional AD Rights value are stored on the existing `public.influencers` row. Contract date and unpaid-payment date may be blank on the initial Payment save and filled later. Saved Execution and Payment records remain editable and are viewable through short-lived authenticated signed URLs.

### Creator loading optimization

For forwarded localhost links and slower networks, initial loading now prioritizes the first creator page and creator count. Metrics availability, team negotiations, employee-directory enrichment, and partnership follow-up hydration no longer block the first usable render. Follow-up records are fetched when the relevant list or dashboard is opened.

## Creator persistence map

| Area | Storage | Current status |
|---|---|---|
| Creator profile and team | `public.influencers` | Persisted |
| Manager contact details | `public.influencers` | Persisted when migration is applied |
| Approach and First Quote | `public.influencers` | Persisted |
| Negotiation rounds and accepted quotation | `public.influencers` | Persisted |
| Founder confirmation | `public.influencers` | Persisted |
| Execution details and costs | `public.influencers` | Persisted |
| Execution contract file | Supabase Storage + path on `public.influencers` | Persisted |
| Dispatch product options | `public.product_map_items.component_name` | Read from Supabase |
| Payment details | `public.influencers` | Persisted when the workflow/payment columns are applied |
| Payment contract and invoice | Supabase Storage + paths on `public.influencers` | Persisted |
| Declined hero panel | None | Placeholder |
| Legacy follow-ups and price history | `public.influencer_followups` | Persisted |

## Creator API

All endpoints require an authenticated session. Write routes additionally require the appropriate creator permission and trusted request origin.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/influencers` | Paginated creator list, optionally filtered by team |
| `POST` | `/api/influencers` | Create a creator |
| `GET` | `/api/influencers/products` | List dispatch product component names |
| `GET` | `/api/influencers/:id` | Read one creator |
| `PATCH` | `/api/influencers/:id` | Edit creator profile fields |
| `DELETE` | `/api/influencers/:id` | Delete creator and follow-up history through the delete RPC |
| `PATCH` | `/api/influencers/:id/approach` | Save Approach and First Quote |
| `PATCH` | `/api/influencers/:id/negotiation` | Save negotiation state and quotation rounds |
| `PATCH` | `/api/influencers/:id/negotiation/founder-confirmation` | Admin Founder acceptance |
| `PATCH` | `/api/influencers/:id/negotiation/founder-rejection` | Admin Founder rejection |
| `PATCH` | `/api/influencers/:id/execution` | Save multipart Execution data and contract |
| `PATCH` | `/api/influencers/:id/payment` | Save multipart Payment details, contract, and invoice |
| `GET` | `/api/influencers/:id/execution-contract` | Create an authenticated signed URL for the saved Execution contract |
| `GET` | `/api/influencers/:id/payment-documents/:documentType` | Create an authenticated signed URL for the saved Payment contract or invoice |
| `GET/POST` | `/api/influencers/:id/followups` | List or add legacy follow-ups |
| `DELETE` | `/api/influencers/:id/followups/:followupId` | Delete one follow-up |
| `PATCH` | `/api/influencers/:id/metrics` | Update actual spend and running-ad totals |
| `GET` | `/api/influencers/metrics` | Admin aggregate creator metrics |

The API also includes availability checks and the team/founder offer endpoints used to keep partially rolled-out Supabase schemas compatible with the frontend.

## Supabase rollout

Database changes are manual. Editing a file in `backend/sql/` does not alter the live Supabase project.

For a new creator installation, review and run:

```text
backend/sql/create_influencer_tables.sql
```

It creates `public.influencers`, `public.influencer_followups`, the create/list/metrics RPCs, indexes, and service-role-only grants. Do not run the fresh-install script against an existing creator schema without reviewing compatibility.

Existing installations use the reviewed additive scripts as needed:

```text
backend/sql/add_creator_team.sql.tmp
backend/sql/add_creator_manager_contacts.sql.tmp
backend/sql/add_creator_metrics.sql.tmp
backend/sql/add_creator_quotation_status.sql.tmp
backend/sql/add_creator_negotiation_history.sql.tmp
backend/sql/add_creator_accepted_details.sql.tmp
backend/sql/add_approach_fields.sql.tmp
backend/sql/add_creator_workflow_negotiation_columns.sql.tmp
backend/sql/add_creator_execution_columns.sql.tmp
backend/sql/delete_influencer_with_followups.sql
```

The workflow/payment rollout requires these nullable columns on `public.influencers`: `payment_contract_path`, `payment_contract_date`, `payment_terms`, `payment_unpaid_date`, `payment_invoice_path`, and the optional `payment_ad_rights` text column from `backend/sql/add_creator_payment_ad_rights.sql.tmp`. Apply schema changes to the target Supabase project manually before enabling Payment saves. The application does not run schema migrations during deployment.

Review the target schema before applying any script. Apply each migration only when its columns/functions are absent, and run its postflight query where provided. The application uses the Supabase service role; browser roles do not receive direct creator table access.

The employee access flag is also required:

```sql
alter table public.employee_users
  add column instagram_creator_access boolean not null default false;
```

Run that statement only if the column does not already exist, then grant access through User Management.

## Other portal features

| Page | Purpose |
|---|---|
| `login.html` | Employee email/password authentication |
| `index.html` | CSV upload and commerce/courier synchronization |
| `work.html` | NDR, OFD, and RTO delivery-exception handling |
| `ops-workspace.html` | Dispatch and warehouse operations |
| `cod-confirmation.html` | COD confirmation and COD-to-prepaid conversion |
| `cs-workspace.html` | Post-delivery customer-service resolutions |
| `abc-workspace.html` | Abandoned-cart calling and retention workflow |
| `report.html` | Team, operational, agent, and incentive reports |
| `influencer-followup.html` | Instagram creator partnership workflow |
| `founder-dashboard.html` | Admin Founder KPIs, products, customers, marketing, P&L, and targets |
| `users.html` | Employee users, roles, and permission management |

The portal also provides:

- Shopify order/customer synchronization.
- Read-only Uniware order synchronization.
- Courier CSV ingestion and canonical status normalization.
- Supabase-backed reporting RPCs and Founder Dashboard caches.
- Direct and group chat with Socket.IO.
- Tasks, unread counts, presence, attachments, and browser notifications.

## Architecture

```text
frontend/*.html
    -> shared browser utilities and page-specific inline UI logic
    -> authenticated Express JSON API / Socket.IO
    -> backend services and validation
    -> Supabase Postgres and private Storage
```

Important paths:

| Path | Responsibility |
|---|---|
| `backend/server.js` | Express routes, authentication, uploads, static pages, and Socket.IO startup |
| `backend/services/influencerCore.js` | Creator validation and persistence rules |
| `backend/services/chatCore.js` | Chat/task data access and rules |
| `backend/services/chatConversations.js` | Conversation membership, pagination, unread state, and attachments |
| `backend/services/socket.js` | Realtime authentication, rooms, presence, and events |
| `backend/sql/` | Manually applied Postgres tables, functions, and compatibility migrations |
| `backend/shopify/` | Shopify GraphQL synchronization |
| `backend/uniware/` | Uniware read-only synchronization |
| `frontend/influencer-followup.html` | Creator workspace UI and workflow state |
| `frontend/js/premium-ux.js` | Authenticated fetch helpers and shared UX behavior |
| `frontend/js/chat.js` | Shared chat widget |
| `docs/WORKLOG.md` | Dated implementation record |
| `PROJECT_BRAIN.md` | Verified project workflow and architecture knowledge |
| `CLAUDE.md` | Detailed development and deployment guide |

## Local setup

Requirements:

- Node.js compatible with Express 5.
- A Supabase project with the required tables/RPCs.
- A configured `backend/.env` or repository-root `.env`.

Install and start:

```bash
cd backend
npm install
npm start
```

The default local URL is:

```text
http://localhost:5000
```

Creator Follow-ups:

```text
http://localhost:5000/influencer-followup.html
```

The service health endpoint is:

```text
GET http://localhost:5000/health
```

## Environment variables

Copy `backend/.env.example` and provide at least:

```env
PORT=5000
NODE_ENV=development
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
JWT_SECRET=replace-with-a-strong-secret
CHAT_ATTACHMENT_BUCKET=GlasafeOPS
CREATOR_CONTRACT_BUCKET=GlasafeOPS
```

`CREATOR_CONTRACT_BUCKET` is optional and falls back to `CHAT_ATTACHMENT_BUCKET`. Other integrations use the Shopify, Uniware, frontend-origin, and cron variables listed in `backend/.env.example`.

Never commit live secrets or service-role credentials.

## Authentication and permissions

- Authentication uses a custom JWT in the `glasafe_auth` httpOnly session cookie.
- Page routes are server-protected; hiding a frontend link is not the security boundary.
- Roles include `ADMIN` and `NON_ADMIN` plus granular employee permission flags.
- Founder Dashboard and Founder creator decisions are Admin-only.
- Creator Follow-ups requires Instagram Creator Access, including for Admin users.
- Creator write APIs repeat authorization checks on the server.

## Chat summary

The shared chat widget supports direct and group conversations, live Socket.IO messages, open tasks, unread counts, presence, attachments, notifications, and per-user conversation hiding. Completed tasks move atomically from `chat_messages` to `chat_completed_tasks`. The widget is injected into authenticated pages through `frontend/js/chat.js`, and the Socket.IO client is loaded when Chat is opened.

## Verification

The backend uses Node's built-in test runner:

```bash
cd backend
npm test
```

Useful non-live checks include Node syntax checks, focused test files, and `git diff --check`. Do not run live Supabase harnesses or backfills as routine verification; scripts documented as live can insert, update, or delete real data.

## Deployment

- One Render web service starts with `node server.js` from `backend/`.
- Build/start settings and production environment variables live in the Render dashboard.
- Pushing to `origin/main` triggers deployment.
- Feature branches should be reviewed and merged through a pull request.
- A repository SQL edit does not deploy a Supabase migration.
- Verify the Render service is available before treating the documented production hostname as live.

## Documentation

- [Project guide](CLAUDE.md)
- [Project brain](PROJECT_BRAIN.md)
- [Worklog](docs/WORKLOG.md)
- [Uniware sync](docs/UNIWARE_SYNC.md)
- [Product mapping](docs/PRODUCT_MAPPING.md)
- [Timezone conventions](docs/TIMEZONES_AND_DATE_RANGES.md)

## License

This is an internal Glasafe operations application. The package currently declares the ISC license; confirm organizational distribution terms before external use.
