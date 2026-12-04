---
id: T22
title: Desktop selling screen
milestone: M4
fix_version: v0.4
size: L
components: [pos-desktop, core]
labels: [performance, offline, compliance]
depends_on: [T14, T18, T21]
prerequisites:
  - At least one USB HID barcode scanner (1D) on the dev machine
jira: TBD
branch: feature/<jira>-selling-screen
---
# T22 — Desktop selling screen

## Goal
A keyboard-first selling screen that adds a scanned item and updates totals within **50 ms p95 at 100k SKUs**. It supports decimal quantities, price levels, serial capture, FEFO batch selection, Rx capture, overrides, holds, and customer/loyalty/credit attach, fully offline.

## Read first
- docs/architecture/pos-keymap.md, performance-budgets.md, sync-protocol.md (C1, C6, C8, C9, C10), regulatory.md (PH-2, PH-4, PH-6)
- docs/plan/tasks/T14, T18

## Scope
**In:**
- **HID scanner detection** (inter-key timing + suffix) that works even when focus is elsewhere.
- An in-memory index (barcode → variant/unit, name tokens) built at startup and updated incrementally on pull.
- Layout: scan/search box (always focused), cart (virtualised), totals panel, shortcut hints.
- Cart engine via `packages/core` `cartTotals()`.
- Line operations:
  - quantity (`F3`, `3*`, decimals for `sell_by_decimal`), unit selection;
  - price override (`F4`) and line discount (`F5`) with limits → manager override;
  - void line (`F9`), order discount (`F10`);
  - hold/recall (`F6`), price check (`F8`).
- **Serial capture** for serial-tracked items (scan IMEI, validate format, check local status).
- **Batch selection:** FEFO by default, manual pick allowed, expired blocked (pharmacy always).
- **MRP cap** enforced.
- **Rx capture** for Rx-only items (prescriber, patient, reference, optional photo) + `pharmacy.dispense_rx` permission or override.
- Customer attach (`F2`, search by phone, quick add) → price level, loyalty preview, credit availability (C8).
- Oversell warning per policy (C1).

**Out:** payment and completion (T23), returns (T24), printing (T26).

## Deliverables
- `apps/pos/src/sell/*`: selling screen, cart, line actions, customer attach.
- `apps/pos/src/scanner/*`: HID scanner detection; in-memory product/barcode index.
- Batch picker, serial capture and Rx capture dialogs.
- Performance benchmark script with a scan-replay fixture.

## Acceptance criteria
- [ ] Scan → line + totals ≤ 50 ms p95 and search ≤ 30 ms p95 with 100k SKUs / 300k barcodes on the reference PC (automated replay benchmark in the PR).
- [ ] A full sale build-up is possible keyboard-only (Playwright keyboard test).
- [ ] Decimal quantities (e.g. 2.75 m cable) price correctly with units conversion.
- [ ] Expired batch can't be added offline (pharmacy); MRP can't be exceeded even with override.
- [ ] Rx-only item without an Rx record or permission is blocked.
- [ ] Discount above role limit requires a manager override, and the override is recorded.
- [ ] All actions work with the network disconnected.

## Tests
- Unit tests (scanner detection, index), component tests, a Playwright keyboard E2E, a performance benchmark script.

## Docs to update
- docs/manuals/customer/05-desktop-pos.md (selling, keys, overrides, serials, batches, Rx)
- docs/architecture/pos-keymap.md (any added actions)
