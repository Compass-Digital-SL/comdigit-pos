---
id: T40
title: Support tooling and procedures
milestone: M6
fix_version: v0.6
size: M
components: [pos-desktop, pos-mobile, admin, docs]
labels: [support, security]
depends_on: [T39]
prerequisites:
  - Jira Service Management Free site (3 agents) or decision to use an alternative
  - Decision on remote desktop tool (self-hosted RustDesk recommended, or AnyDesk)
jira: TBD
branch: feature/<jira>-support-tooling
---
# T40 — Support tooling and procedures

## Goal
Support can solve problems quickly and safely: an in-app diagnostics bundle, consented remote support, update recovery tools, plus the written onboarding, migration and troubleshooting procedures and the ticketing setup.

## Read first
- MASTER-PLAN §13
- docs/architecture/security.md (diagnostics, impersonation), incident-response.md

## Scope
**In:**
- **Diagnostics bundle** (POS desktop/phone + server):
  - app/version info, settings (secrets removed), recent logs (PII-redacted), sync state, self-check results, device profile, printer status;
  - created by the user and **uploaded only with consent** to the customer's own server (support fetches it via the fleet console).
- **Local DB recovery tool** (support-only, permission-gated): export old DB/journal from safe mode, import unsynced sales to the server, verify.
- **Update recovery:** pin version, roll back the desktop app to the previous version (kept installer), safe-mode entry from the launcher; Android: staged rollout halt procedure.
- **Remote support:** RustDesk self-hosted relay setup guide (or AnyDesk), consent script, session logging policy.
- **Procedures** in the support manual:
  - onboarding playbook (10 steps, MASTER-PLAN §13);
  - data migration;
  - hardware install;
  - **troubleshooting guides**: printer, Bluetooth pairing, scanner, camera, drawer, sync stuck, terminal offline, clock skew, update failed, quarantine;
  - escalation.
- **Ticketing:** Jira Service Management setup (request types, SLAs per support plan, canned responses), linked to Jira dev issues.

**Out:** AI chat support (later).

## Deliverables
- Diagnostics bundle (POS desktop, phone, server) with redaction and consented upload.
- Support recovery tool for safe-mode DBs and unsynced sales.
- Desktop rollback and version pin; remote-support setup guide.
- Support manual procedures and JSM configuration notes.

## Acceptance criteria
- [ ] A diagnostics bundle contains no personal data or secrets (automated scan of a generated bundle).
- [ ] Bundle upload requires explicit consent and is audited.
- [ ] A support engineer can recover a terminal from safe mode and replay its unsynced sales on a test machine using only the manual (dry run recorded).
- [ ] Desktop rollback to the previous version works offline.
- [ ] Each troubleshooting guide is tested by someone other than the author (recorded in PROGRESS.md).
- [ ] JSM request types and SLAs configured (or alternative documented).

## Tests
- Redaction tests for the bundle, an integration test for recovery import, manual procedure dry runs.

## Docs to update
- docs/manuals/support/01-onboarding-playbook.md, 02-data-migration.md, 04-troubleshooting.md (create), 05-remote-support-and-diagnostics.md, 06-update-recovery.md, 10-sla-and-ticketing.md (create)
- docs/manuals/customer/15-troubleshooting-faq.md (create: customer-facing subset)
