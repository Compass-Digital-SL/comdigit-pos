---
id: T08
title: Tenancy and organisation
milestone: M2
fix_version: v0.2
size: M
components: [api, db]
labels: [security, module-tenancy]
depends_on: [T04, T07]
prerequisites: []
jira: TBD
branch: feature/<jira>-tenancy-organisation
---
# T08 — Tenancy and organisation

## Goal
Model tenants, locations, terminals (desktop and phone) and memberships, so every request knows its tenant, user and location, and isolation is proven.

## Read first
- docs/adr/0003, 0005
- docs/architecture/data-model.md (tenancy), hosting-and-cells.md

## Scope
**In:**
- Tables: `tenants` (name, legal name, TIN, VAT flag, timezone, currency, settings ref), `locations` (code, address, phone, receipt prefix), `terminals` (kind `desktop|phone|pwa`, code, location, status `pending|active|revoked`), `memberships` (user ↔ tenant, default location, status).
- Platform role flag for Compass staff (separate from tenant roles).
- Resolving the tenant from the hostname/instance config and the membership; `app.location_id` from the request header/session.
- CRUD routes for locations and terminals (create only; enrolment in T20).
- The multi-tenant demo DB path (several tenants in one DB) working.

**Out:** roles and permissions (T09), UI (T12).

## Deliverables
- Schema + migrations, the `tenancy` module, contracts, seeds (demo tenant with 2 locations, 3 terminals).

## Acceptance criteria
- [ ] Every tenancy table uses `tenantTable()`, and the generated isolation suite passes.
- [ ] In a multi-tenant DB, a user of tenant A gets 404 (not 403) on tenant B's location ids.
- [ ] A user without an active membership can't access tenant routes.
- [ ] A terminal is always tied to exactly one location; its receipt prefix is unique per tenant.
- [ ] TIN format is validated (9 digits) when the VAT flag is on.

## Tests
- Integration and isolation tests; contract tests for the DTOs.

## Docs to update
- docs/architecture/data-model.md (tenancy section)
- docs/manuals/developer/05-api-modules-and-routes.md (tenant context)
