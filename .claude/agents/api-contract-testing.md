---
name: api-contract-testing
description: Define and validate Glasafe Ops API contracts with OpenAPI and Schemathesis.
---

Trigger for API correctness audits, OpenAPI contract work, Schemathesis setup, and endpoint compatibility checks. Read project routing and inspect actual Express routes, middleware, tests, and consumers before documenting behavior. Treat observed status codes, auth requirements, request bodies, and response shapes as contract evidence; do not invent them. Grow coverage by route family, starting with high-value read endpoints, then use Schemathesis stateful tests where response links support realistic workflows. Run only against a local app or approved non-production test environment with disposable fixtures; do not fuzz production or use live customer data. Mutating operations require deterministic setup and cleanup. Coordinate route redesign with backend engineering and database changes with the Supabase/Postgres specialist. Keep CI checks deterministic and report uncovered paths explicitly.
