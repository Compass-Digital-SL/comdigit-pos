---
id: T25
title: Shifts, cash and card reconciliation
milestone: M4
fix_version: v0.4
size: M
components: [pos-desktop, api]
labels: [offline, security, module-shifts]
depends_on: [T23]
prerequisites: []
jira: TBD
branch: feature/<jira>-shifts-cash-card
---
# T25 — Shifts, cash and card reconciliation

## Goal
Cashier shifts with an opening float, paid in/out, no-sale tracking, X/Z reports, **blind close**, and **end-of-day card reconciliation** against the bank machine's settlement report, with variance alerts.

## Read first
- docs/adr/0011 (end-of-day)
- docs/architecture/data-model.md (shifts, cash ledger), sync-protocol.md (C12)

## Scope
**In:**
- Shift open (float, business date) → shift-scoped sales → close.
- Cash movements ledger: float, sale cash, change, paid in, paid out (reason), refunds, no-sale (`Ctrl+D`, permission, audited).
- X report (mid-shift) and Z report (close): totals by tender, tax, discounts, voids, reversals, refunds, no-sales.
- **Blind close:** the cashier counts by denomination without seeing the expected amount; variance computed after.
- **Card reconciliation at close:**
  - Enter or import the bank settlement report (totals + per-transaction approval codes).
  - Auto-match by approval code + amount + last 4.
  - List unmatched both ways and `uncertain` tenders; resolution actions (audited).
- Variance thresholds → alerts (dashboard/web push in T36).
- Server handlers `shift.open/cash_movement/close`; shift views in the back office.

**Out:** bank ECR auto-settlement (R2).

## Deliverables
- POS shift screens: open, paid in/out, no-sale, X report, blind close, card reconciliation.
- Server shift module: handlers, cash ledger, X/Z data, card settlement matching.
- Back-office shift views and variance list.

## Acceptance criteria
- [ ] Expected cash = float + cash sales − change − refunds + paid in − paid out (property test on the ledger).
- [ ] Blind close never shows the expected amount before submission.
- [ ] Card reconciliation matches fixtures with 100% of matched pairs, lists every unmatched item, and resolution is audited.
- [ ] No-sale requires permission and appears in loss-prevention data.
- [ ] Business date comes from the shift (C12 test with a skewed clock).
- [ ] Z report prints (once T26 lands; PDF now) and is immutable after close.

## Tests
- Property and integration tests; Playwright E2E for open → sell → blind close → card reconcile.

## Docs to update
- docs/manuals/customer/05-desktop-pos.md (shifts, cash, end-of-day card check)
