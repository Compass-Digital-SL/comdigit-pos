---
id: T17
title: Inventory ledger, serials/IMEI and warranty
milestone: M3
fix_version: v0.3
size: L
components: [api, db, core]
labels: [module-inventory, module-serials-warranty, performance]
depends_on: [T13]
prerequisites: []
jira: TBD
branch: feature/<jira>-inventory-ledger
---
# T17 — Inventory ledger, serials/IMEI and warranty

## Goal
An append-only stock ledger with derived levels, weighted-average cost, the oversell policy, adjustments, reorder points, and the full **serial/IMEI lifecycle with warranty lookup**.

## Read first
- docs/architecture/data-model.md (inventory, ledgers), sync-protocol.md (C1, C5)
- docs/adr/0007, 0008

## Scope
**In:**
- `stock_movements` (append-only; reasons: opening, sale, return, adjustment, transfer_out/in, grn, supplier_return, count_variance, reversal), `stock_levels` (variant × location × batch?) maintained in the same transaction.
- A nightly verification job recomputing levels from the ledger with a drift alert.
- **Weighted-average cost** per variant × location, updated on receipts; cost snapshot on each sale movement (for margin).
- Oversell policy per tenant: `allow_flag` (default) / `warn`; a negative-stock list.
- Adjustments with reason codes + permission + audit.
- Reorder point/qty per variant × location; a low-stock query.
- **Serials:**
  - Table `serials` (serial/IMEI, variant, status `in_stock|sold|returned|in_transit|rma|written_off`, location, sale ref, warranty start/end).
  - IMEI validation (Luhn) when the type is IMEI.
  - A serial history view and warranty lookup by serial.
  - Serial conflict queue (sync C5) with a resolution API.

**Out:** batches (T18), transfers and counts (T19), GRN (T33).

## Deliverables
- The `inventory` module: services `recordMovements()` (used by sales/GRN/transfers), level queries, cost service, serial service.

## Acceptance criteria
- [ ] The app role can't UPDATE or DELETE movements; levels always equal the ledger sum (property test with random movement sequences).
- [ ] Concurrent sales of the same variant don't lose updates (concurrency test with 50 parallel transactions).
- [ ] Weighted-average cost matches hand-calculated fixtures.
- [ ] A serial can't be sold twice online; offline double-sale produces a conflict queue item (simulated).
- [ ] Warranty lookup by serial returns the sale, customer and warranty end date.
- [ ] Stock level query for one location ≤ 20 ms p95 at 100k variants.

## Tests
- Property, concurrency and integration tests; EXPLAIN checks on hot queries.

## Docs to update
- docs/manuals/customer/04-stock.md (create: stock levels, adjustments, serials, warranty lookup)
- docs/architecture/data-model.md (inventory)
