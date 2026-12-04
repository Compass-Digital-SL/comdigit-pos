---
id: T43
title: Security, compliance and incident response
milestone: M7
fix_version: v0.7
size: L
components: [api, admin, pos-desktop, pos-mobile, agent, infra, docs]
labels: [security, compliance]
depends_on: [T38]
prerequisites:
  - A lawyer for the PDPA review and the hosting-location (cross-border transfer) opinion
  - Time from management for the incident tabletop exercise
jira: TBD
branch: feature/<jira>-security-compliance
---
# T43 — Security, compliance and incident response

## Goal
Reach the ASVS L2 baseline with evidence, fix all high and critical findings, finish the incident response plan and rehearse it, and complete the **PDPA compliance pack** and **legal review of hosting location** (a go-live gate).

## Read first
- docs/adr/0016, 0018
- docs/architecture/security.md, incident-response.md, regulatory.md (PDPA)

## Scope
**In:**
- **Threat model** (STRIDE) for API, sync, agent/release chain, fleet console, printing plugin, phone POS; mitigations tracked.
- **ASVS L2 audit:** every row in security.md has status + evidence; gaps fixed in this task or as blocking follow-ups.
- **claude-security scan** of the full codebase; triage; fixes with regression tests.
- Dependency and image scan clean (no high/critical without an accepted, dated exception).
- **Incident response:** finalise incident-response.md (contacts in the private vault), break-glass procedure tested, **tabletop exercise** (scenario: ransomware on a cell + suspected exposure) with notes and actions.
- **PDPA pack:** processor agreement template, privacy notice template for shops, DPIA, DPO guidance, records of processing, breach notification procedure, retention schedule.
- **Legal review** of hosting location (Sri Lankan host vs Singapore/India) recorded with a decision.
- Security headers/CSP verification across all apps (automated test).

**Out:** paid external penetration test (optional, if budget, before T46).

## Deliverables
- Threat model (`docs/architecture/threat-model.md`).
- Fixes for scan and audit findings, each with a regression test.
- `docs/compliance/` PDPA pack; hosting-location legal opinion record.
- Final incident-response plan and tabletop exercise notes.

## Acceptance criteria
- [ ] Threat model written; every high risk has a mitigation or an accepted risk signed by management.
- [ ] security.md: every ASVS L2 row is `done` with evidence or has an approved exception.
- [ ] claude-security scan: zero open high/critical findings.
- [ ] Tabletop exercise done; actions logged in Jira.
- [ ] PDPA pack documents exist in `docs/compliance/` and are reviewed by the lawyer.
- [ ] Hosting-location legal opinion recorded; the hosting default adjusted if needed (ADR amendment).

## Tests
- Regression tests for every fixed finding; header/CSP tests; isolation suite rerun.

## Docs to update
- docs/architecture/security.md, incident-response.md, regulatory.md
- docs/manuals/developer/13-security-practices.md (create)
- docs/manuals/support/08-incident-handling.md (create)
- docs/manuals/customer/16-privacy-and-data.md (shop obligations, privacy notice)
