---
id: T19
title: Transfers and stock-takes
milestone: M3
fix_version: v0.3
size: M
components: [api, admin]
labels: [module-transfers, module-stock-take, mobile]
depends_on: [T11, T17]
prerequisites: []
jira: TBD
branch: feature/<jira>-transfers-stock-takes
---
# T19 — Transfers and stock-takes

## Goal
Move stock between locations with an in-transit state, and count stock with a scanner **or a phone camera**, with variance approval. Includes the inventory UI.

## Read first
- docs/plan/tasks/T17, T18
- docs/architecture/data-model.md (inventory)

## Scope
**In:**
- **Transfers:**
  - States: draft → sent (out movements + in-transit) → received (full/partial with discrepancy) → closed.
  - Serials and batches carried through.
  - Expired batches blocked.
  - Printable transfer note (via printing engine later; PDF now).
- **Stock-takes:**
  - Full or partial (by category/brand/bin).
  - Count sheets.
  - Counting by HID scanner (desktop) or **phone camera** (continuous scan, +1 per scan, qty edit).
  - Multiple counters merge.
  - A freeze snapshot; variance report; approval with permission → count_variance movements.
- Inventory UI: levels by location, movement history, adjustments, low stock, serial lookup, batch/expiry views.

**Out:** POS-side counting (later), cycle-count scheduling (R2).

## Deliverables
- Transfers and stock-count tables, services and routes in the inventory module.
- Admin pages: transfers, stock-takes (desktop + phone camera counting), inventory views.
- Transfer note PDF.

## Acceptance criteria
- [ ] A transfer never loses stock: out + in-transit + in always balance (property test).
- [ ] Partial receipt records a discrepancy and requires a reason.
- [ ] A count by phone camera of 200 items works at 360 px with ≤ 300 ms per scan.
- [ ] Sales during a count are handled (snapshot-based variance) and documented.
- [ ] Variance approval creates ledger movements and an audit entry.
- [ ] All screens pass at 360 px, tablet and desktop; keyboard flow on desktop.

## Tests
- Integration and property tests; Playwright E2E for transfer and a camera count (mobile viewport with a mocked camera).

## Docs to update
- docs/manuals/customer/04-stock.md (transfers, stock-takes with phone)
