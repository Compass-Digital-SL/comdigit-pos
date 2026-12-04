---
id: T31
title: Customers and customer credit
milestone: M5
fix_version: v0.5
size: L
components: [admin, api, pos-desktop, pos-mobile]
labels: [compliance, offline, module-customers, module-customer-credit]
depends_on: [T11, T23]
prerequisites: []
jira: TBD
branch: feature/<jira>-customers-credit
---
# T31 — Customers and customer credit

## Goal
Phone-first customer profiles, quick add on POS and phone, credit limits and on-account sales (offline-safe), debtor payments, statements and aging, plus the **PDPA data-subject tools**.

## Read first
- docs/architecture/sync-protocol.md (C7, C8), regulatory.md (PDP-1 to PDP-5)
- docs/architecture/data-model.md (customers-credit)

## Scope
**In:**
- Customers: phone (unique per tenant, E.164), name, optional email/address/TIN/birthday, price level, tags, consent flags (marketing SMS/WhatsApp/email with timestamps), receipt preference, notes.
- Quick add on POS (`F2`) and phone; merge on duplicate phone (C7) with re-pointing; a manual merge tool.
- **Credit:**
  - Limit, terms (days).
  - On-account tender (`A`).
  - Credit ledger (append-only); debtor payments (POS or back office) with receipts.
  - Statements (PDF/WhatsApp); aging buckets.
  - Over-limit override (`credit.over_limit`), offline rule C8.
  - Interest/penalties out of scope.
- Customer history (sales, returns, serials/warranties, loyalty).
- **PDPA tools:**
  - export (JSON + PDF);
  - rectify;
  - **delete-or-anonymise** (transactions kept, personal fields anonymised);
  - retention job (anonymise inactive after N years, configurable);
  - access audit for exports and bulk views.
- Import adapter for customers with opening credit balances (T16 framework).

**Out:** loyalty (T32), marketing campaigns (R2).

## Deliverables
- Customers and credit modules (schema, services, routes, sync handlers `customer.upsert`, `credit.sale`, `customer.payment`).
- Admin customer pages, statements, aging; POS/phone quick add.
- PDPA tools: export, rectify, anonymise, retention job, access audit.
- Import adapter for customers with opening credit balances.

## Acceptance criteria
- [ ] Offline credit sale beyond `last_synced_available − unsynced` is blocked without override (C8 test row green).
- [ ] Duplicate phone from two offline terminals merges automatically, with ledgers re-pointed (C7 row green).
- [ ] Balance always equals the ledger sum; statements reconcile to the ledger (property test).
- [ ] Anonymisation removes personal data from customer rows, receipts links and search, but keeps transaction totals intact.
- [ ] Data export contains all personal data held for the subject (checked against the schema list).
- [ ] Screens pass at 360 px, tablet and desktop; POS quick add is keyboard-only on desktop and ≤ 3 taps on phone.

## Tests
- Property tests (ledger), integration tests (merge, anonymise), sync matrix rows C7/C8, E2E.

## Docs to update
- docs/manuals/customer/09-customers-credit-loyalty.md (create: customers, credit)
- docs/manuals/customer/16-privacy-and-data.md (create: PDPA tools)
- docs/architecture/regulatory.md (PDP evidence)
