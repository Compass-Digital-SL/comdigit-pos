---
id: T42
title: Realistic performance and load testing
milestone: M7
fix_version: v0.7
size: L
components: [api, pos-desktop, pos-mobile, db, infra]
labels: [performance]
depends_on: [T38]
prerequisites:
  - A temporary 8 GB load-test VPS and a 2 GB VPS (destroy after the run)
  - Reference PC and reference phones available
jira: TBD
branch: feature/<jira>-performance-load-tests
---
# T42 — Realistic performance and load testing

## Goal
Prove every performance budget under realistic data and load, fix what fails, and leave a repeatable suite: reduced nightly in CI, full before each release.

## Read first
- docs/architecture/performance-budgets.md (all), sync-protocol.md
- docs/plan/tasks/T04 (synthetic generator)

## Scope
**In:**
- **Synthetic data set:** 100k products, 300k barcodes, 20 locations, 200 terminals (incl. phones), 5 years of history (~10M sale lines), 50k customers with credit and loyalty ledgers, 20k serials, 30k batches. Generated reproducibly (seeded).
- **k6 scenarios:**
  1. 200 terminals reconnecting at once with **7 days of offline sales** each.
  2. 50 terminals selling continuously for 8 h (soak).
  3. A **full cell of 25 customers** under concurrent load on 8 GB.
  4. Reports over 10M lines during selling.
  5. Admin API mix.
  6. SSE dashboards.
- **Client benchmarks:** desktop POS on the reference PC (cold start, scan, search, pay → print, 8 h RAM soak); phone POS on reference phones (cold start, decode, tap → line, RAM); admin Lighthouse.
- **DB review:** pg_stat_statements top queries, EXPLAIN plans, index fixes, PgBouncer decision for cells, Postgres tuning per server size.
- Fixes for every budget breach (or an ADR amendment if a budget is unrealistic, never a silent change).
- CI: reduced nightly suite with scaled budgets; a full suite workflow (manual dispatch) attached to release notes.

**Out:** chaos and hardware tests (T44).

## Deliverables
- Seeded synthetic data set at full scale (`packages/db/synthetic`).
- `tests/perf/k6/*` scenarios; client benchmark harnesses for desktop and phone.
- DB tuning, index fixes, PgBouncer decision; nightly reduced suite workflow and full-suite manual workflow.

## Acceptance criteria
- [ ] Every budget in performance-budgets.md is measured and met; results table in the PR and in the doc.
- [ ] Scenario 1: all offline sales accepted with zero errors and zero duplicates; other traffic stays within budget.
- [ ] Scenario 3: 25 customers on 8 GB meet API budgets; capacity guide in hosting-and-cells.md confirmed or corrected.
- [ ] 8 h soak shows no memory growth trend on the POS or API.
- [ ] The nightly reduced suite runs in CI and fails on regression.

## Tests
- k6 scripts, client benchmark harnesses, EXPLAIN assertions for hot queries.

## Docs to update
- docs/architecture/performance-budgets.md (measured results)
- docs/architecture/hosting-and-cells.md (capacity guide)
- docs/manuals/developer/09-testing.md (create: performance section)
