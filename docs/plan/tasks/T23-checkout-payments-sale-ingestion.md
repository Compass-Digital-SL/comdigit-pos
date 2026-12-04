---
id: T23
title: Checkout, payments and sale ingestion
milestone: M4
fix_version: v0.4
size: L
components: [pos-desktop, api, core]
labels: [offline, module-sales, module-payments]
depends_on: [T22]
prerequisites: []
jira: TBD
branch: feature/<jira>-checkout-payments
---
# T23 — Checkout, payments and sale ingestion

## Goal
Complete sales offline with multiple tenders (cash, standalone card, QR, bank, account, loyalty points). Enforce the **standalone card terminal safeguards**, recover from crashes after payment, number receipts per terminal, and ingest sales on the server idempotently, recomputing with core.

## Read first
- docs/adr/0011-card-and-online-payment-flows.md
- docs/architecture/sync-protocol.md (§5, C2–C4, C8, C9, C15), data-model.md (sales, payments)

## Scope
**In:**
- **POS pay screen** (`F12`; keys `C K Q B A L X`): multi-tender, change calculation, cash rounding.
- **Card tender:**
  - Approval code + last 4 required.
  - Manager override without them.
  - The `uncertain` state with "check last transaction" guidance.
  - Cancelling a sale with an approved card tender forces complete or void-on-terminal + void reference.
- The `PaymentTerminal` adapter interface (`startPayment/cancel/queryLast/void/refund/settlementReport`) with the **standalone (manual) implementation**.
- Tender persisted **before** finalise. A **recovery screen** on restart for incomplete sales with tenders.
- Atomic local commit: sale + lines + tenders + journal line + outbox command (`sale.complete`); receipt number `<LOC>-<T>-<seq>`.
- Loyalty redemption as tender per C9 (offline allowance); credit sale per C8 (override above available).
- **Server ingestion** handler for `sale.complete`:
  1. Validate.
  2. Recompute with core; flag mismatches.
  3. Write sales/lines/tenders.
  4. Write stock movements (FEFO re-allocation C6, serial status C5).
  5. Write credit/loyalty ledgers.
  6. Run receipt gap detection.
  7. Flag possible duplicates (C3).
  8. Emit outbox events (dashboard, receipts).
- Back-office API for sales list/detail (UI in T30).

**Out:** reversal/returns (T24), shift reconciliation (T25), printing (T26), digital receipts (T29).

## Deliverables
- `apps/pos/src/pay/*`: pay screen, tenders, card safeguards, recovery screen.
- `packages/core/src/payments/terminal.ts`: `PaymentTerminal` interface + standalone implementation.
- `apps/api/src/modules/sales/*`, `payments/*`: `sale.complete` handler and sales read API.
- Conflict-matrix tests for C2, C3, C4, C8, C9, C15.

## Acceptance criteria
- [ ] Card tender without approval code + last 4 is impossible without an audited manager override.
- [ ] Killing the app after a card tender is recorded → on restart the recovery screen appears and the sale can't be silently lost.
- [ ] Sale commit (local) ≤ 50 ms; the whole pay → done flow is keyboard-only.
- [ ] Server ingestion is idempotent (re-push 3× → one sale, one set of movements); ≤ 100 ms p95 per command.
- [ ] A total mismatch between terminal and server recompute is flagged, never silently changed.
- [ ] The sync matrix rows for C2, C3, C4, C8, C9 and C15 pass.
- [ ] Receipt numbers are unique per terminal and gaps are detected server-side.

## Tests
- Unit tests (tender state machine), integration tests (ingestion), crash-recovery E2E, conflict matrix rows.

## Docs to update
- docs/manuals/customer/05-desktop-pos.md (payments, card machine procedure, recovery screen)
- docs/architecture/sync-protocol.md (mark rows implemented)
