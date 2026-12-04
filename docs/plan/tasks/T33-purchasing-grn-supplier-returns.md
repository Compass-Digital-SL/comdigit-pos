---
id: T33
title: Purchasing, GRN and supplier returns
milestone: M5
fix_version: v0.5
size: L
components: [api, admin]
labels: [module-purchasing, module-grn, module-supplier-returns, mobile]
depends_on: [T11, T17, T18]
prerequisites: []
jira: TBD
branch: feature/<jira>-purchasing-grn
---
# T33 — Purchasing, GRN and supplier returns

## Goal
Order from suppliers, receive goods with **serial and batch/expiry capture**, update costs and prices, print labels after receiving, return goods (incl. expired stock), and track basic payables.

## Read first
- docs/architecture/modules-and-templates.md (purchasing modules), data-model.md (purchasing)
- docs/plan/tasks/T17, T18, T27

## Scope
**In:**
- Suppliers (contacts, terms, TIN, products supplied with supplier codes and last cost).
- **Purchase orders:**
  - draft → sent (PDF/WhatsApp/email) → partially received → received/closed; cancel.
  - Reorder suggestions from reorder points.
- **GRN:**
  - Against a PO or direct.
  - Quantities in purchase units (conversion to stock units).
  - Cost incl. discounts and taxes (input VAT recorded).
  - **Serial capture** (scan list), **batch/lot + expiry + MRP capture**.
  - Over-receipt rules.
  - Posting creates stock movements and updates weighted-average cost.
  - Optional selling-price update suggestions (margin rule).
  - **Labels after GRN** (T27 flow).
- **Supplier returns:** select batch/serial, reason (damaged, expired, wrong item), credit note reference, stock out movements.
- **Payables (basic):** supplier ledger (append-only): GRN creates a payable, payments recorded, supplier statement, aging.
- Phone: GRN counting with the camera (receive by scanning).

**Out:** landed-cost allocation (R2), supplier portals.

## Deliverables
- Purchasing module: suppliers, purchase orders, GRN posting, supplier returns, payables ledger.
- Admin pages for all of the above, plus phone GRN receiving with the camera.
- PO and GRN PDFs; label printing hook after GRN.

## Acceptance criteria
- [ ] GRN posting is atomic: stock, cost, serials, batches and payable all succeed or none do.
- [ ] Batch-tracked products can't be received without lot + expiry; pharmacy also requires MRP.
- [ ] Serial count must equal the received quantity for serial-tracked items.
- [ ] Expired stock can be returned to the supplier (allowed path) but not sold or transferred.
- [ ] Weighted-average cost and payables match hand-calculated fixtures.
- [ ] Screens pass at 360 px, tablet and desktop; camera receiving works on a phone.

## Tests
- Integration tests (posting atomicity, costing), Playwright E2E (PO → GRN with batches → labels → supplier return).

## Docs to update
- docs/manuals/customer/10-purchasing.md (create)
