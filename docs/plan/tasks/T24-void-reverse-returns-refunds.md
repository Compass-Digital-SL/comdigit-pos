---
id: T24
title: Void, reverse sale, returns and refunds
milestone: M4
fix_version: v0.4
size: M
components: [pos-desktop, api]
labels: [offline, security, module-sales]
depends_on: [T23]
prerequisites: []
jira: TBD
branch: feature/<jira>-void-reverse-returns
---
# T24 — Void, reverse sale, returns and refunds

## Goal
Every way to undo or partly undo a sale. Each is a **new linked transaction**, permission-checked and audited, with stock, serials, batches, loyalty and credit reversed correctly, online and offline.

## Read first
- MASTER-PLAN §7 (sale actions table)
- docs/architecture/sync-protocol.md (C11), pos-keymap.md (`F7`, `F11`)

## Scope
**In:**
- **Void (before payment):** clears the cart (`Ctrl+Shift+V`); audited if lines were scanned.
- **Reverse sale (`F11`):**
  - Select a completed sale (by receipt scan, number, or recent list).
  - Requires `sales.reverse` + a reason.
  - Creates a linked reversal: stock back (same batches and serials), tenders reversed (cash out of drawer; card void reference required), loyalty earn/redeem reversed, credit reversed.
  - Original marked *Reversed*; a reversal slip.
  - Offline rules per C11.
- **Return/refund (`F7`):**
  - By receipt barcode or blind (permission).
  - Partial quantities.
  - Restock or damaged (write-off reason).
  - Refund method (cash, card refund reference, store credit to account, loyalty points).
  - Serial returned to stock or RMA.
- **Exchanges:** a return + new sale in one flow.
- Server handlers `sale.reverse`, `return.complete` with validation (can't return more than sold, across multiple returns).

**Out:** gift cards/store credit as a separate tender type (R2), supplier returns (T33).

## Deliverables
- POS flows: void, reverse (`F11`), return (`F7`), exchange.
- Server handlers `sale.reverse` and `return.complete`.
- Reversal and return slips (templates for T26).

## Acceptance criteria
- [ ] Returned qty can never exceed sold qty across all returns (property test).
- [ ] A reversal restores stock to the exact batches and serials, and reverses loyalty and credit ledgers (integration).
- [ ] Reversal/return without the permission requires an audited manager override.
- [ ] Reversing another terminal's sale offline follows C11 (blocked or override with manual reference).
- [ ] Card refunds require a reference; cash refunds create a cash movement.
- [ ] All flows are keyboard-only on desktop.

## Tests
- Property tests (return limits), integration tests, Playwright keyboard E2E for reverse and partial return.

## Docs to update
- docs/manuals/customer/05-desktop-pos.md (void, reverse, returns, exchanges)
