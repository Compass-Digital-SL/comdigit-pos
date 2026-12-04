---
id: T30
title: Sales back office, quotations and A4 VAT invoices
milestone: M5
fix_version: v0.5
size: L
components: [admin, api]
labels: [compliance, module-quotations-invoices, mobile]
depends_on: [T11, T23]
prerequisites:
  - An accountant available to review sample tax invoices and the VAT split rules (sign-off gate)
jira: TBD
branch: feature/<jira>-sales-backoffice-invoices
---
# T30 — Sales back office, quotations and A4 VAT invoices

## Goal
Managers can see and act on every sale. Staff can create quotations and convert them to sales. Registered businesses issue **A4 tax invoices in the IRD gazette format**, with structured data ready for RAMIS.

## Read first
- docs/architecture/regulatory.md (VAT-4 to VAT-10), docs/adr/0018
- docs/architecture/sync-protocol.md (C13 quarantine)

## Scope
**In:**
- **Sales list** (filters: date, location, terminal incl. phones, cashier, tender, status, flags such as possible duplicate, outdated price, total mismatch) and **sale detail** (lines, tenders, batches/serials, audit trail, linked reversals/returns).
- Reprint and resend (print/PDF/WhatsApp/SMS/email).
- **Quotations:** create (back office or POS), validity date, PDF/WhatsApp share, convert to sale (POS pick-up or back-office sale with stock movement).
- **Tax invoices:**
  - Issue from a sale or directly in the back office.
  - Purchaser details + TIN.
  - **Automatic split**: VAT-taxable items on the tax invoice, exempt items on a separate invoice.
  - Gazette fields.
  - Sequential, never-reused numbering.
  - Cancellation via credit/debit note.
  - Structured JSON stored per invoice (RAMIS-ready).
- **Delivery notes** (hardware template).
- **Reversals view** and **quarantine review** (fix-and-replay, void-with-reason).
- Back-office sale entry (for invoice-only businesses, e.g. hardware wholesale).

**Out:** RAMIS API submission (R2), document designer (T37: default templates now).

## Deliverables
- Admin: sales list and detail, quotations, tax invoices, delivery notes, reversals view, quarantine review, back-office sale entry.
- Invoice service: VAT split, numbering series, credit/debit notes, RAMIS-ready JSON schema.
- Default PDF templates for invoice, quotation and delivery note.

## Acceptance criteria
- [ ] A tax invoice contains every VAT-4 field; mixed carts split automatically (golden tests).
- [ ] Invoice numbers are sequential per series with no reuse, even under concurrency (test).
- [ ] Structured invoice JSON validates against the stored RAMIS-ready schema.
- [ ] Quotation → sale conversion keeps prices (or re-prices by setting) and is traceable.
- [ ] Quarantine items can be fixed and replayed once, or voided with a reason (audited).
- [ ] Every screen passes at 360 px, tablet and desktop; keyboard flows on desktop.
- [ ] **Accountant sign-off** of sample invoices recorded in PROGRESS.md (or flagged as a blocker for T46).

## Tests
- Golden PDF snapshot tests, integration tests, Playwright E2E (quote → sale → tax invoice).

## Docs to update
- docs/manuals/customer/08-sales-invoices-quotations.md (create)
- docs/architecture/regulatory.md (evidence for VAT rows)
