# ABC retention-window rollout

This change gives the retention campaign the first 30 hours after an ABC lead is created. Existing assigned ABC tickets remain visible and savable during rollout. New or unassigned tickets are shown only when they are older than 30 hours and have no matching Shopify order during the lead's first 30 hours.

## Before applying

1. Confirm the application version containing the updated `server.js`, `abc-workspace.html`, and SQL files is deployed or ready to deploy.
2. Confirm no live SQL session is currently changing `abc_leads` or `shopify`.
3. Record the count of currently assigned ABC leads for a post-apply comparison.
4. Export or save the current definitions of the ABC listing and save functions if a rollback is required.

## Apply in Supabase SQL Editor

Run the files in this order, each as a complete script:

1. `backend/sql/abc_retention_window.sql`
2. `backend/sql/get_abc_workspace_orders_paginated.sql`
3. `backend/sql/assign_abc_workspace_tickets.sql`
4. `backend/sql/save_abc_workspace_case.sql`

The first script creates the Shopify contact/time indexes. The next two replace the list and assignment behavior. The final script protects saves while allowing already assigned tickets to finish.

## Post-apply checks

- Refresh ABC in an existing agent tab and confirm currently assigned tickets are still present.
- Confirm a lead younger than 30 hours cannot be newly claimed.
- Confirm an eligible lead older than 30 hours can be claimed.
- Confirm a phone-only and an email-only Shopify match are hidden from the unassigned queue.
- Confirm a currently assigned recent ticket can be saved and then disappears after release if it is still ineligible.
- Confirm ABC totals and pagination match the visible rows.
- Run `notify pgrst, 'reload schema';` if the API reports a stale function schema cache.

## Application cache

After the SQL is applied, restart or redeploy the app version that clears ABC cache after Shopify sync. Agents should refresh the ABC page once after rollout.

Do not run live SQL, backfills, or deployment steps until explicitly requested.
