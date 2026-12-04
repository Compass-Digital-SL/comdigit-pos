# ADR-0005: Multi-tenant-capable data model with RLS defence in depth
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
A customer database normally holds one business (tenant). Some cases need several tenants in one database:
- Compass's demo, training and staging databases.
- A franchise owner who runs several separate businesses.
- A possible future Compass-hosted SaaS tier.

Isolation bugs are the most damaging class of defect in a POS/retail system.

## Decision
- Every tenant-owned table has `tenant_id uuid NOT NULL` and **`ALTER TABLE … ENABLE ROW LEVEL SECURITY; ALTER TABLE … FORCE ROW LEVEL SECURITY`**, with a policy `tenant_id = current_setting('app.tenant_id')::uuid`.
- The API runs every request in a transaction that first does `SET LOCAL app.tenant_id = …` and `SET LOCAL app.user_id = …`. Without them, RLS returns no rows.
- **DB roles:**
  - `migrator` owns the schema and runs migrations.
  - `app_<customer>` is the application role: no BYPASSRLS, no DDL, `CONNECT` only to its own database.
  - `readonly_<customer>` is optional, for reports and exports.
- Composite indexes lead with `tenant_id`. Unique constraints include `tenant_id`, e.g. `(tenant_id, phone)` on customers.
- **Hierarchy:** tenant → locations → terminals (desktop and phone) → shifts. Users get memberships with roles scoped to all locations or to specific ones.
- **Generated isolation tests** (T04) introspect every table with `tenant_id` and prove that cross-tenant reads and writes fail, both through the API (IDOR fuzzing per route) and directly through the app role. A second suite proves cross-database access fails on a cell.

## Consequences
- Every query pays a small RLS cost. It is mitigated by `tenant_id`-leading indexes and measured in T42.
- Forgetting `tenant_id` on a new table fails CI, because the isolation generator flags tables without a policy.

## Alternatives considered
- **Schema-per-tenant:** migration overhead, and still needs per-DB isolation between customers.
- **Application-only filtering:** a single missed `WHERE` leaks data. Rejected.
