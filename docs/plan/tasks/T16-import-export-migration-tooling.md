---
id: T16
title: Import/export and data migration tooling
milestone: M3
fix_version: v0.3
size: M
components: [api, admin]
labels: [onboarding, security]
depends_on: [T11, T13]
prerequisites: []
jira: TBD
branch: feature/<jira>-import-export
---
# T16 — Import/export and data migration tooling

## Goal
Move a new customer's data in within hours: an import wizard with templates, a dry run and a validation report for every R1 entity, plus exports. Includes the documented **stock cut-over procedure**.

## Read first
- MASTER-PLAN §13 (onboarding, data migration)
- docs/architecture/security.md (import/export rows)

## Scope
**In:**
- CSV/XLSX import framework: column mapping, saved mappings, a dry run with row-level errors, idempotent re-run (upsert by natural keys), background job with progress.
- Entities:
  - Catalogue: products, variants, barcodes, prices, categories.
  - Parties: suppliers, customers with **opening credit balance** and **opening loyalty balance** (as ledger opening entries).
  - Stock: opening stock per location, **serials**, **batches with expiry** (opening movements land once T17/T18 tables exist; the importer plugs in by entity adapter).
- Exports of the same entities (CSV/XLSX, formula-injection safe).
- Stock cut-over procedure (doc): freeze → count → import opening stock → verify → go live.

**Out:** migration from specific competitor systems (handled via mapping templates, not code).

## Deliverables
- An import/export module with entity adapters (catalogue now; stock/credit/loyalty adapters registered by T17/T18/T31/T32 using the same framework), the admin wizard, downloadable templates.

## Acceptance criteria
- [ ] 100k products + 300k barcodes import in ≤ 10 min on the staging cell with a validation report.
- [ ] A dry run makes no changes; a re-run doesn't duplicate.
- [ ] Bad rows are reported with row number, column and reason; good rows can be committed separately.
- [ ] Exported cells starting with `= + - @` are escaped (test).
- [ ] Opening balances create ledger entries, never edited balances.
- [ ] Wizard usable at 360 px (upload from phone) and on desktop.

## Tests
- Integration tests with fixture files (good, bad, huge); a performance test on synthetic data.

## Docs to update
- docs/manuals/support/02-data-migration.md (create: templates, mapping, cut-over)
- docs/manuals/customer/03-products-and-prices.md (import/export section)
