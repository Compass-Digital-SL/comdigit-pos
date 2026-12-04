---
id: T34
title: Pharmacy compliance
milestone: M5
fix_version: v0.5
size: M
components: [api, admin, pos-desktop]
labels: [compliance, module-pharmacy]
depends_on: [T18, T22]
prerequisites:
  - A pharmacist or regulatory adviser available to review the compliance checklist (sign-off gate)
jira: TBD
branch: feature/<jira>-pharmacy-compliance
---
# T34 — Pharmacy compliance

## Goal
A pharmacy can operate within NMRA rules: prescriptions are recorded at dispense, controlled drugs have a register, MRP is enforced and reported, recalls are traceable, and a pharmacist role exists, with a sign-off checklist for go-live.

## Read first
- docs/architecture/regulatory.md (PH-1 to PH-11), docs/adr/0018
- docs/plan/tasks/T13, T18, T22

## Scope
**In:**
- **Prescription records:** prescriber (name, registration no.), patient (name, age, optional customer link), date, reference/photo, items dispensed, dispensing pharmacist. Created at the POS (T22 capture) and synced (`rx.record` command); a back-office register with search and print.
- **Controlled-drug register:** append-only per schedule item (receipts from GRN, dispenses, returns, adjustments) with running balance; register report (printable, per item, per period).
- **MRP enforcement checks:** an MRP violation report (attempted overrides, imports with price > MRP, GRN MRP changes); MRP change history.
- **Recall report** (from T18 trace) with customer contact list (where consented or legally required).
- Pharmacist role (system role preset) and `pharmacy.dispense_rx`; who-dispensed recorded.
- **Compliance checklist** page: settings verified (expired block on, MRP cap on, Rx required), plus the sign-off record (who, when, notes).

**Out:** e-prescription integrations; insurance claims.

## Deliverables
- Pharmacy module: prescriptions, dispense records, controlled-drug register, `rx.record` sync handler.
- Reports: MRP violations, recall, controlled register (printable).
- Pharmacist role preset and the compliance checklist page with sign-off record.

## Acceptance criteria
- [ ] An Rx-only item can't be sold without an Rx record, online or offline.
- [ ] Controlled register balances equal the stock ledger for those items (property test).
- [ ] The MRP violation report lists every attempted violation (from audit) and import rejection.
- [ ] Recall report for a batch lists all dispenses with patient/customer details per access rules (audited view).
- [ ] The checklist shows all required settings and blocks "ready for go-live" until each passes.
- [ ] **Pharmacist/adviser sign-off** recorded in PROGRESS.md (or flagged as a blocker for T46).

## Tests
- Integration and property tests; E2E for dispense with Rx → register → report.

## Docs to update
- docs/manuals/customer/11-pharmacy.md (Rx, controlled register, MRP, recall, checklist)
- docs/architecture/regulatory.md (PH evidence)
