---
id: T46
title: v1.0 release and pilot
milestone: M7
fix_version: v1.0
size: M
components: [infra, pos-desktop, pos-mobile, docs]
labels: [release]
depends_on: [T41, T42, T43, T44, T45]
prerequisites:
  - Windows code-signing certificate (OV/EV) issued
  - Android release signing key and Play Console production access
  - 2 pilot shops signed (one retail; one pharmacy or cosmetics)
  - Accountant sign-off (T30) and pharmacist sign-off (T34) completed
  - Management decisions on the hosting-fee lapse policy and update eligibility
jira: TBD
branch: chore/<jira>-v1-release-pilot
---
# T46 — v1.0 release and pilot

## Goal
Ship v1.0: signed builds, promotion beta → stable, the go-live checklist, two pilot shops live with four weeks of hypercare, and an exit report proving the R1 exit criteria.

## Read first
- MASTER-PLAN §16 (R1 exit criteria), §13 (onboarding), §15 (releases)
- docs/manuals/support/01-onboarding-playbook.md

## Scope
**In:**
- **Code signing:** Windows installer signed (certificate via offline/HSM step); Android AAB signed; signatures verified in the release workflow.
- **Release:** v1.0.0 via release-please → beta (pilot shops) → soak → stable.
- **Go-live checklist** (per customer): hosting chosen and provisioned, legal/PDPA gate passed, template applied, data migrated and reconciled, hardware from the SHL installed and tested, phone POS paired with a Bluetooth printer, staff trained (desktop, phone, power-cut drill), backups and restore test green, monitoring on, support contacts given.
- **Pilots:** shop A (retail template), shop B (pharmacy or cosmetics). At least one real or simulated power-cut day using phone billing.
- **Hypercare:** 4 weeks; a daily reconciliation check (server vs terminals vs card settlements); issues triaged in Jira with SLA.
- **Exit report:** each R1 exit criterion with evidence; lessons learned; R2 planning input (R2-00 task).

**Out:** R2 features.

## Deliverables
- Signed Windows installer and Android AAB for v1.0.0; promotion through beta to stable.
- Go-live checklist (per customer) and completed checklists for both pilots.
- Hypercare reconciliation log and `docs/plan/R1-EXIT-REPORT.md`.

## Acceptance criteria
- [ ] v1.0.0 tagged; signed installer and AAB published; agents on pilot instances updated through the channel.
- [ ] Both pilots live 4 weeks; reconciliation shows **zero unexplained missing or duplicate sales**.
- [ ] At least one power-cut day handled with phone billing (documented).
- [ ] A new shop provisioned in < 1 day with zero code changes on **both** hosting options (rehearsal or real).
- [ ] Restore drill completed within RTO.
- [ ] Accountant and pharmacist sign-offs, PDPA pack and hosting legal review referenced in the exit report.
- [ ] Exit report committed to `docs/plan/R1-EXIT-REPORT.md`.

## Tests
- Release smoke on staging and beta; daily reconciliation during hypercare.

## Docs to update
- docs/plan/PROGRESS.md (R1 closed), ROADMAP.md (R2 kickoff)
- docs/manuals/** (any corrections from the pilot)
