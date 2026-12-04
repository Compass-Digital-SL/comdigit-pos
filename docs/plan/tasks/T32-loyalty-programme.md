---
id: T32
title: Loyalty programme
milestone: M5
fix_version: v0.5
size: M
components: [api, admin, pos-desktop, pos-mobile, core]
labels: [offline, module-loyalty]
depends_on: [T14, T31]
prerequisites: []
jira: TBD
branch: feature/<jira>-loyalty
---
# T32 — Loyalty programme

## Goal
A simple, configurable points programme. Customers earn on purchases, move through tiers, and redeem points as a tender. It follows the offline rules (earn always, redeem with care), with expiry, notifications and an accurate liability figure.

## Read first
- docs/architecture/sync-protocol.md (C9), data-model.md (loyalty ledger)
- docs/plan/tasks/T14 (earn calculation)

## Scope
**In:**
- Programme config:
  - earn rate (points per amount), category/brand multipliers and exclusions;
  - minimum spend;
  - point value for redemption, minimum points to redeem, max % of bill;
  - expiry (months, rolling or fixed);
  - tiers (thresholds by spend/points in a period, tier multipliers).
- Loyalty ledger (append-only): earn, redeem, expire, adjust (permission `loyalty.adjust`, reason, audited), reversal entries (from T24).
- POS: balance shown on customer attach; redeem as tender (`L`) with an online balance check, or the offline allowance (C9); earn preview on the receipt.
- Loyalty card: the phone number, or a printed barcode card (generated code mapped to the customer).
- Notifications: SMS/WhatsApp after a sale (points earned, balance) per consent; expiry reminders.
- Expiry job (idempotent).
- Liability: outstanding points × value (feeds T35).
- Opening balances via import (T16 framework).

**Out:** coupons/promotions (R2), cross-business coalitions.

## Deliverables
- Loyalty module: programme config, tiers, ledger, expiry job, notifications.
- POS: balance display, `L` redemption tender, loyalty card lookup.
- Admin loyalty settings, customer points view, adjustments; opening-balance import adapter.

## Acceptance criteria
- [ ] Earn calculation matches core golden tests incl. multipliers and exclusions.
- [ ] Offline redemption above the allowance is blocked; over-redemption after sync is flagged (C9 row green).
- [ ] Reversal of a sale reverses earn and redeem exactly (integration).
- [ ] The expiry job is idempotent and expires only eligible points (FIFO by earn date).
- [ ] Balance = ledger sum (property test); liability report reconciles to the ledger.
- [ ] Notifications respect consent flags.

## Tests
- Unit/property tests (earn, expiry FIFO), integration tests, sync matrix row C9.

## Docs to update
- docs/manuals/customer/09-customers-credit-loyalty.md (loyalty)
