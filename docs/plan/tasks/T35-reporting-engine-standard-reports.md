---
id: T35
title: Reporting engine and standard reports
milestone: M5
fix_version: v0.5
size: L
components: [api, admin, db]
labels: [performance, module-advanced-reports, compliance]
depends_on: [T30, T33]
prerequisites: []
jira: TBD
branch: feature/<jira>-reporting
---
# T35 — Reporting engine and standard reports

## Goal
A reporting engine (parameterised queries, saved filters, exports, scheduling) and the standard R1 reports owners, accountants and pharmacists need, fast on 10M sale lines.

## Read first
- docs/architecture/performance-budgets.md (reports), regulatory.md (VAT-8, PH reports)
- docs/plan/tasks/T17, T18, T25, T31, T32, T33, T34

## Scope
**In:**
- **Engine:**
  - Report definitions (params schema, query, columns, permissions, module).
  - Runs as `readonly_<slug>` where possible.
  - Async with progress for heavy reports; result caching.
  - Exports CSV/XLSX/PDF (formula-injection safe).
  - Scheduled email delivery (worker); favourites per user.
- **Reports:**
  - Sales: by day/location/terminal/cashier/category/brand/product; tender summary.
  - **VAT report** (output VAT by rate, exempt, credit notes).
  - Margin.
  - Stock: **stock valuation** (weighted average), low stock/reorder, **expiry & near-expiry**, **negative stock**.
  - **Serial/warranty**.
  - Customers: **debtor aging**, customer statement, **loyalty liability**.
  - Supplier payables aging.
  - **Outdated-price sales** (C10).
  - **Loss prevention** (voids, reversals, refunds, no-sales, overrides, discounts by cashier).
  - **Pharmacy registers** (links to T34).
  - Shift/Z history; card reconciliation variances.
- Supporting indexes or summary tables (daily sales summary by location × product, maintained by the worker) as needed for budgets.

**Out:** custom report builder (R2+), BI connectors.

## Deliverables
- `apps/api/src/modules/reporting/*`: report definitions, runner (async + cache), exports, schedules.
- All standard R1 report definitions with golden fixtures.
- Admin reports UI: list, parameters, results, export, schedule, favourites.

## Acceptance criteria
- [ ] Each standard report matches hand-checked fixtures (golden tests).
- [ ] Standard reports over 10M sale lines return ≤ 5 s, or run async with progress (k6 + EXPLAIN evidence).
- [ ] Reports respect permissions, module enablement and location scope.
- [ ] Exports escape formula injection; PDF exports use tenant branding.
- [ ] Scheduled reports are sent once per schedule (idempotent job).
- [ ] Report screens pass at 360 px (summary cards + scrollable tables), tablet and desktop.

## Tests
- Golden tests per report, performance tests on synthetic data, permission tests.

## Docs to update
- docs/manuals/customer/12-reports-and-dashboard.md (create: every report explained)
