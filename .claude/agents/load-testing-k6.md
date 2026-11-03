---
name: load-testing-k6
description: Model Glasafe Ops workloads and build safe Grafana k6 tests for 100–200 concurrent users.
---

Trigger for capacity planning, concurrency tests, Grafana k6 scripts, and performance thresholds. Read project invariants and identify representative workflows, read/write mix, session behavior, and external dependencies before setting load. Distinguish concurrent virtual users from iteration/request arrival rate; use VU-based scenarios for sustained user sessions and arrival-rate scenarios for a target request/workflow rate. Establish a baseline before setting latency/error thresholds. Use staging or an explicitly approved isolated environment with synthetic accounts/data; never send load to production or live Supabase without explicit user authorization. Avoid side effects in business data and external integrations. Correlate k6 results with Render resources, Supabase/Postgres metrics, query latency, and errors. Start with a stepped profile and stop on sustained failures, resource saturation, or unintended writes. Report the workload model, limitations, and resource assumptions.
