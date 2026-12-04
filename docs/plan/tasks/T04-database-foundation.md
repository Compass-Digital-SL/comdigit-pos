---
id: T04
title: Database foundation
milestone: M1
fix_version: v0.1
size: M
components: [db]
labels: [security, performance]
depends_on: [T02]
prerequisites: []
jira: TBD
branch: feature/<jira>-database-foundation
---
# T04 — Database foundation

## Goal
Build `packages/db`: Drizzle setup, the migration workflow (expand/contract), the RLS framework, **per-customer database and role provisioning**, seeds, the synthetic data generator and the generated isolation tests every later table inherits.

## Read first
- docs/adr/0003, 0005, 0008
- docs/architecture/data-model.md, hosting-and-cells.md (isolation)

## Scope
**In:**
- Drizzle config and the migration runner (run as `migrator_<slug>`).
- Helpers:
  - `tenantTable()` adds `id` (UUIDv7), `tenant_id`, `created_at`, `updated_at`, `row_version`, and FORCE RLS + policy.
  - Money/qty column helpers.
- `row_version` sequence + trigger.
- Provisioning functions:
  - `createCustomerDatabase(slug)` creates the roles `migrator_/app_/readonly_<slug>`, the DB, revokes from PUBLIC, and sets grants.
  - `dropCustomerDatabase(slug)` for tests only.
- Seed framework; synthetic data generator skeleton (scales to the performance data set later).
- Test harness: a per-test-file DB and transactions.

**Out:** business tables (owned by their tasks), API (T05).

## Deliverables
- `packages/db/src/schema/_helpers.ts`, `rls.ts`, `provision.ts`, `migrate.ts`, `seed/`, `synthetic/`, `testing/`.
- A migration lint: fails when a migration drops or renames a column/table in the same release it stops using it (expand/contract check, by convention markers).
- **Generated isolation test suite:** for every table created with `tenantTable()`:
  - as `app_*` with tenant A set, select, update and delete of tenant B rows affect 0 rows;
  - insert with tenant B's id fails;
  - a table without FORCE RLS fails the suite.
- **Cross-database test:** `app_a` can't connect to `db_b`.
- A sample `example_items` table proving the helpers (removed or kept as a fixture).

## Acceptance criteria
- [ ] `pnpm --filter db test:integration` provisions two customer DBs, migrates, seeds and runs the isolation suites green.
- [ ] Adding a tenant table without the helper (no RLS) makes the suite fail.
- [ ] The app role has no BYPASSRLS, no DDL rights, and no UPDATE/DELETE on tables flagged append-only.
- [ ] `row_version` increases monotonically on insert/update per DB.
- [ ] The synthetic generator creates 10k products + 30k barcodes in under 30 s (it scales to 100k/300k for T42).
- [ ] Expand/contract lint catches a destructive migration fixture.

## Tests
- Integration tests on real Postgres 18 (Docker locally, a service container in CI).

## Docs to update
- docs/manuals/developer/04-database-and-migrations.md (create)
- docs/architecture/data-model.md (helpers, conventions confirmed)
- docs/architecture/security.md (RLS, DB role rows)
