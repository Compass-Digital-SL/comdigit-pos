---
id: T18
title: Batches and expiry
milestone: M3
fix_version: v0.3
size: M
components: [api, core]
labels: [module-batches-expiry, compliance, offline]
depends_on: [T17]
prerequisites: []
jira: TBD
branch: feature/<jira>-batches-expiry
---
# T18 — Batches and expiry

## Goal
Batch-level stock with expiry dates, **FEFO** allocation, a block on expired stock (online and offline), near-expiry alerts and **batch recall traceability**, for pharmacy and cosmetics.

## Read first
- docs/architecture/regulatory.md (PH-4, PH-5, PH-8), sync-protocol.md (C6)
- docs/plan/tasks/T17

## Scope
**In:**
- `batches` (lot no., expiry date, manufacture date?, MRP override per batch, supplier ref); movements carry `batch_id` when the product tracks batches.
- **FEFO allocation** in `packages/core` (pure: given batch levels + qty → allocation), used by POS and server.
- Expired-batch block at sale and transfer: configurable for retail, always on for pharmacy.
- Server re-allocation on sync when the terminal's batch is exhausted (C6) with a flag.
- Near-expiry alert job (configurable days per tenant/category) → notifications.
- **Recall trace:** given a batch, list remaining stock by location and every sale (date, receipt, customer if known).
- Batch-aware stock views; expiry calendar.

**Out:** GRN batch capture UI (T33), POS batch picker UI (T22).

## Deliverables
- `batches` schema + migration; batch-aware movements in the inventory module.
- `packages/core/src/inventory/fefo.ts` (pure FEFO allocation) with property tests.
- Near-expiry alert job (worker) and recall trace API.

## Acceptance criteria
- [ ] FEFO property tests: allocation is always earliest-expiry first and never allocates expired stock (pharmacy).
- [ ] An expired batch can't be sold or transferred (API test); terminals block it offline (contract test of the core rule).
- [ ] Recall trace for a batch returns all sales and stock within 1 s on the synthetic data set.
- [ ] Near-expiry alerts are generated once per batch per threshold (idempotent job).
- [ ] Batch MRP overrides product MRP in the MRP cap check.

## Tests
- Property tests (FEFO), integration tests (block, recall), a job idempotency test.

## Docs to update
- docs/manuals/customer/04-stock.md (batches, expiry, recall)
- docs/manuals/customer/11-pharmacy.md (create: batches and expiry section)
