# Plan: Instagram Influencer Follow-up

> Superseded by the user's two-table decision. Do not execute this eight-table
> plan. The agreed schema is now `backend/sql/create_influencer_tables.sql`:
> `influencers` plus `influencer_followups`, with no quotation ID/table.
> Any later UI/API work must be replanned against those two tables.

## Goal

Build the persistent, staff-only Instagram Influencer Follow-up module, beginning with a prominent `+ Add Influencer` workflow that captures the supplied profile and Instagram-performance fields, then supports the complete discussion, quotation, follow-up, and history lifecycle required by `C:\Users\anwes\Downloads\codex_instagram_influencer_followup_prompt.md`.

## Current context / assumptions

- The application is one Express 5 service: `backend/server.js` serves authenticated HTML pages from `frontend/`; the frontend remains inline-per-page by project convention.
- Authentication uses the existing `employee_users` cookie/JWT model. There is no existing influencer page, route, API, service, SQL schema, or permission flag in this workspace. The current shared navigation tab points at `/influencer-followup.html`, so that route currently resolves through static-file handling and is not a usable module screen.
- SQL files in `backend/sql/` are manually applied in the Supabase SQL editor. Editing the repository must not be represented as applying the live schema.
- Preserve the currently modified navigation files, the user’s pre-existing Founder chart-width edits, and the untracked `PICS/` reference folder. Do not revert or stage unrelated work.
- The supplied short form requirements add these profile attributes beyond the long specification’s base schema: Instagram profile URL, contact number, email, city, multi-select content categories, content language, engagement rate, and audience location. This plan treats those additional fields as optional unless the long specification explicitly makes the corresponding core field required.
- Required at creation: strict alphabetic influencer name, normalized Instagram username, exact followers count, Previously Worked selection, first discussion label/topic, and assigned discussion owner. The `+ Add Influencer` UI may also create an optional initial quotation and pending follow-up in the same atomic request.

## Architecture / proposed approach

Keep the single Express service and use the existing authenticated backend as the trusted Supabase gateway; do not expose a browser Supabase client. Add one inline page, `frontend/influencer-followup.html`, a focused service/router boundary, `backend/services/influencerFollowup.js`, pure request validation in `backend/services/influencerFollowupValidation.js`, and one manually applied module SQL file, `backend/sql/influencer_followup.sql`.

Use a module workspace and explicit membership table rather than inventing a parallel login system or granting every employee broad data access. The backend derives actor identity from `req.user`, resolves `INFLUENCER_WORKSPACE_ID` server-side, authorizes every read/write in the SQL workflow, and returns bounded list/detail/due-task projections. SQL owns multi-row atomicity, immutable quotations, audit events, idempotency, locking, and cross-workspace integrity; the frontend owns only rendering, local field feedback, and retryable request state.

## Step-by-step tasks

### 1. Freeze the contract and add test scaffolding before production code

1. Add `docs/INFLUENCER_FOLLOWUP_CONTRACT.md` with the request/response envelopes, allowed operation names, route permission behavior, list pagination limits, field types, and error shape.
2. Add `backend/test/influencerValidation.test.js`, `backend/test/influencerFollowup.test.js`, `backend/test/influencerUi.test.js`, `backend/test/influencerNavigation.test.js`, and `backend/test/influencerDatabase.test.js` as focused Node built-in-test suites. Do not modify the generic test runner: `backend/package.json` already runs `node --test test/*.test.js`.
3. Start with a minimal failing validation test for the core create payload:

```js
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateOperation } = require("../services/influencerFollowupValidation");

test("create profile rejects a follower shorthand", () => {
  assert.throws(() => validateOperation("create_profile", {
    name: "Aarohi Mehta",
    instagram_username: "@aarohi.mehta_21",
    followers_count: "150k",
    previously_worked: false,
    discussion: {
      discussion_label: "November Glassware Campaign",
      topic_discussed: "1 Reel + 2 Stories",
      owner_id: "00000000-0000-4000-8000-000000000001"
    }
  }), /followers_count/);
});
```

4. Run the RED command from `backend/`:

```bash
node --test test/influencerValidation.test.js
```

Expected before implementation: one assertion failure because the validation module/operation does not exist, not a syntax or environment failure.

### 2. Define the module schema and manual rollout order

1. Create `backend/sql/influencer_followup.sql`. Make it idempotent where safe (`create table if not exists`, guarded constraints/indexes) and document the exact manual application order at its top.
2. Create these workspace-scoped tables using UUID primary keys and `timestamptz` audit timestamps:
   - `influencer_workspaces` and `influencer_workspace_members` (`ADMIN`, `MEMBER`, optional `VIEWER`), mapped to `employee_users.id`.
   - `influencers`: core identity/metrics plus `instagram_profile_url`, `contact_number`, `email`, `city`, `content_categories text[]`, `content_language`, `engagement_rate numeric(5,2)`, and `audience_location`.
   - `influencer_discussions`, `influencer_quotations`, `influencer_followups`, `influencer_activity_log`, and private `influencer_idempotency`.
3. Enforce normalized username uniqueness per workspace even for archived profiles, exact non-negative digit-string-compatible counts, `numeric(12,2)` money, valid status/source/channel/outcome sets, one quotation number per discussion, matching workspace parents, and the pending/completed/cancelled field combinations.
4. Add triggers/functions for `updated_at`, version increments, immutable quotation protection, audit insertion, and protected final-agreement references. Revoke browser-facing table/function privileges and keep RLS enabled; only the trusted service gateway may invoke the narrowly scoped module workflow functions.
5. Add module SQL workflow functions for: create profile + initial discussion (+ optional quotation/task), create discussion for existing profile, list/filter/summarize, detail, add quotation, schedule/log/complete/reschedule/cancel task, complete-and-schedule-next, finalize, decline/close/reopen, reassign, archive/restore.
6. Use a durable idempotency row lookup before first-use temporal validation for create, complete-and-schedule-next, and finalize operations. Lock the discussion row when allocating `quotation_number` or terminally changing a discussion.
7. Write a database test first for the create transaction, then execute real SQL against a fresh isolated PostgreSQL engine. If no local Postgres/Docker exists, install `@electric-sql/pglite` only under the Hermes scratch directory, pass its location through a test-only environment variable, and report the test as skipped if unavailable. Never load production `.env`, initialize the hosted client, or seed a live project.

RED command:

```bash
INFLUENCER_PGLITE_PATH="$TMPDIR/influencer-pglite/node_modules/@electric-sql/pglite" node --test test/influencerDatabase.test.js
```

Expected before SQL: a failing assertion that `influencers`/the create workflow is absent. GREEN means the real SQL creates one profile, one discussion, an audit row, and no partial row after a deliberately invalid optional child payload.

### 3. Implement pure validation and data-shaping helpers

1. Create `backend/services/influencerFollowupValidation.js` with no Supabase import. Export `validateOperation`, strict `normalizeInstagramUsername`, digit-string count parsing, money-string validation, alphabetical Unicode-name validation, and request-key/pagination/sort whitelist helpers.
2. Support the exact Add Influencer field mapping:

```js
{
  name,
  instagram_username,
  instagram_profile_url: null,
  contact_number: null,
  email: null,
  city: null,
  content_categories: [],
  content_language: null,
  followers_count,              // decimal digit string, never JS Number
  max_reel_reach: null,         // explicit unavailable => null
  engagement_rate: null,        // decimal string, 0–100 when supplied
  audience_location: null,
  previously_worked,            // boolean, not "Yes"/"No"
  discussion: {
    discussion_label,
    topic_discussed,
    owner_id
  },
  initial_quotation: null,
  initial_followup: null
}
```

3. Reject unknown protected fields, unsafe JavaScript numeric values, leading/trailing invalid strings, missing required boolean selection, invalid URL/email when supplied, invalid UUID owner IDs, duplicate/empty categories, and non-IST-safe ambiguous schedule inputs.
4. Write one RED→GREEN vertical test per validation behavior: names, usernames, counts/reach-null, boolean choice, optional profile fields, money precision, and future/past timestamp rules. Run only the focused file after each slice:

```bash
node --test test/influencerValidation.test.js
```

Expected GREEN: all described validation cases pass with no network or database access.

### 4. Add the authenticated backend gateway and page routing

1. Add `backend/services/influencerFollowup.js`. This service receives a trusted actor from `server.js`, resolves `INFLUENCER_WORKSPACE_ID`, loads module membership, calls only allowlisted SQL RPC/workflow names, maps known SQL errors to stable HTTP errors, and serializes `bigint` metrics as strings.
2. In `backend/server.js`, add the literal page route before `express.static`:

```js
app.get(
  "/influencer-followup.html",
  requirePageAuth,
  requireInfluencerFollowupPageAccess,
  sendFrontendFile("influencer-followup.html")
);
```

Implement `requireInfluencerFollowupPageAccess` as a configuration/membership check that returns a clear configuration-required or forbidden page response without widening unrelated existing permissions.
3. Add authenticated routes beneath `/api/influencer-followup` for `GET /discussions`, `GET /discussions/:id`, `GET /followups`, `GET /directory`, and a single allowlisted `POST /operations/:operation` write endpoint. Each request must use server-derived actor/workspace; never accept arbitrary workspace/actor identities from the browser.
4. Add route/gateway tests first with stubbed service boundaries: unauthenticated requests redirect/reject; non-member/viewer writes reject; allowed member create sends only validated fields; page route does not fall through to static-file aliases. Then implement the smallest routing/service code to make them pass.

Focused commands:

```bash
node --test test/influencerFollowup.test.js test/influencerNavigation.test.js
```

Expected GREEN: protected route and API behavior are deterministic without invoking hosted Supabase.

### 5. Build the main page and the Add Influencer form as the first complete UI slice

1. Create `frontend/influencer-followup.html` as a protected inline page, loading the same `session-guard.js`, `premium-ux.css`, `workspace-theme.css`, `chat.css`, `premium-ux.js`, `helpers.js`, and `chat.js` conventions as the other workspace pages.
2. Render a top-right `+ Add Influencer` button on the list view. Clicking it opens an accessible modal/drawer with labelled sections:
   - Influencer Details: all supplied Basic Information fields.
   - Instagram Performance: followers, max reel reach plus explicit `Not available`, engagement rate, audience location.
   - Discussion Details: label, topic, owner (default current user), plus optional initial quotation and follow-up.
3. Use a true multi-select control or checkbox-group semantics for Content Category. Keep the option source local/configured until product supplies a controlled taxonomy; preserve unknown legacy values in display mode.
4. Implement fields with client-side feedback matching the pure validator, but submit the original normalized envelope only to the server. Disable save while submitting; preserve input and display a retry action on network/server failure. Escape all returned text using `WorkspaceUtils.escapeHtml` or text-node APIs.
5. Start with a jsdom UI test that asserts the Add button exists, opens the form, contains all supplied field labels, has no preselected Previously Worked value, posts the expected JSON shape, and preserves a failed draft. Run RED first:

```bash
node --test test/influencerUi.test.js
```

Then implement only the form/list shell required for that test and re-run the same command until GREEN.

### 6. Add discussion list, filters, summaries, and detail history incrementally

1. Write a failing API/UI test for a server-paginated discussion row that shows: influencer name, username, discussion label, follower/reach metrics, prior-work flag, owner, status, latest/final quotation, next follow-up, last contact, and actions.
2. Implement bounded server-side search/filter/sort/page controls. Permit only documented sort/filter keys. The default sort is case-insensitive name ascending with a stable ID tie-breaker. Price filters must explicitly target `latest_quotation` or `final_quotation`.
3. Add summaries using the same authorized filtered relation as the corresponding list/due view: distinct active profiles, open discussions, overdue, due-today, and confirmed discussions. Do not substitute workspace-wide counts for a personal filter.
4. Add a discussion detail view with Overview, Quotations & Follow-ups, and Activity History. Generate quotation/follow-up tabs from returned records, keep Final Quotation visible when empty, and fetch authoritative latest/final/next/last aggregates separately from paginated histories.
5. Add workflow dialogs for quotation revisions, scheduling/logging/completing/rescheduling/cancelling tasks, finalization (with bounded navigable preview of every pending task), decline/close, reopen, reassignment, archive/restore. Each dialog needs explicit confirmation where it changes terminal/cancellation state.
6. Follow RED→GREEN per action in `backend/test/influencerFollowup.test.js` and `backend/test/influencerUi.test.js`; never implement all actions before proving their first failing behavioral test.

### 7. Verify security, concurrency boundaries, docs, and navigation completion

1. Add isolated-database tests for cross-workspace reference rejection, member/viewer/admin permissions, immutable quotes/audits, archive exclusion, idempotency same-key replay vs changed payload conflict, expected-version conflicts, quotation numbering, and Asia/Kolkata due grouping.
2. Treat PGlite’s single connection as insufficient evidence for simultaneous finalization/quotation allocation races. Document a separately authorized multi-connection PostgreSQL verification command and leave it explicitly unperformed until an isolated database is provided.
3. Add `docs/INFLUENCER_FOLLOWUP.md` and `docs/INFLUENCER_FOLLOWUP_SCHEMA.md`: environment setting (`INFLUENCER_WORKSPACE_ID` server-only), SQL-editor apply order, initial module-workspace/member provisioning, member roles, route list, rollback limits, and statement that no production SQL is applied by repository edits.
4. Update `backend/.env.example` with an empty `INFLUENCER_WORKSPACE_ID=` placeholder only; never copy a real workspace ID or secret into docs/tests.
5. Update `CLAUDE.md` and `PROJECT_BRAIN.md` only with verified module route/architecture facts. Append a dated `docs/WORKLOG.md` entry after implementation.
6. Update the existing nine shared navigation templates so the Instagram tab points to the now-real protected page and preserves its right-of-Report placement. Add a test that all protected pages include exactly one tab and that `/influencer-followup.html` is in `backend/test/sessionGuard.test.js`’s protected-page set.

## Tests / validation

Run in this order; do not run live Supabase harnesses as routine validation:

```bash
# RED/GREEN loops for one narrow slice at a time
cd backend
node --test test/influencerValidation.test.js
node --test test/influencerFollowup.test.js test/influencerNavigation.test.js
node --test test/influencerUi.test.js
INFLUENCER_PGLITE_PATH="$TMPDIR/influencer-pglite/node_modules/@electric-sql/pglite" node --test test/influencerDatabase.test.js

# Safe existing targeted harnesses after relevant frontend changes
node scripts/test-founder-ui.js
node scripts/test-chat-notify.js

# Full project suite only after focused feature checks are green
npm test

# Static and diff checks
node --check server.js
node --check services/influencerFollowup.js
node --check services/influencerFollowupValidation.js
git diff --check
```

Expected outcomes:

- Each new test must first fail because the behavior is missing, then pass after only its minimal implementation.
- Isolated database tests must report `pass` or an explicit `skip` with the missing optional engine reason; a skip is not a pass.
- `npm test` must pass without introducing failures in existing workspaces, login/session guard, chat, reports, or founder UI.
- Browser verification must cover an authenticated module member creating the provided Aarohi scenario, seeing the saved list/detail/history after refresh, and an unauthorized user being denied. This requires a deliberately configured local/isolated identity setup, not production credentials.

## Risks, tradeoffs, and open questions

- The complete prompt requires persistent Supabase state, but the repository uses manually applied SQL rather than migrations. Code can be implemented/tested locally, but production readiness still requires explicit SQL application, a configured `INFLUENCER_WORKSPACE_ID`, and initial workspace membership provisioning.
- The navigation icon is currently visible on every protected page but targets a missing route. Implement the page route early so this becomes an authenticated configuration-required/forbidden state rather than a 404.
- The supplied short form says “Assigned Team Member,” while the long prompt distinguishes profile owner and discussion owner. This plan stores the selected person as the first discussion owner and retains a profile owner field for future profile-level assignment; confirm whether product needs separate values exposed in the first form.
- Content category taxonomy, contact-number normalization, required/optional status for profile URL/email/city/language/audience location, and engagement-rate precision were not specified. The plan uses reversible nullable values, text[] categories, string contact values, and `numeric(5,2)` percentage validation. Confirm controlled options/requirements before rollout.
- “Visible by everyone” means the nav tab renders for every authenticated workspace page; it must not mean all users automatically gain module data access. Page/API access remains explicit module membership authorization.
- Real concurrent race verification needs a multi-connection isolated PostgreSQL environment. Do not claim PGlite’s serialized execution proves that property.
- No deployment, production SQL application, membership provisioning, or live data write is part of implementation without explicit authorization.
