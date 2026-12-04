---
id: T38
title: Business templates, provisioning and provisioning tests
milestone: M6
fix_version: v0.6
size: L
components: [api, admin, infra, db]
labels: [delivery, security]
depends_on: [T34, T37]
prerequisites: []
jira: TBD
branch: feature/<jira>-templates-provisioning
---
# T38 — Business templates, provisioning and provisioning tests

## Goal
Deliver a new shop by configuration in **under one day**: 9 business templates, a provisioning wizard, tenant configuration as YAML, and **automated provisioning tests** that prove every template works from scratch with zero code. A lint rule stops customer-specific code.

## Read first
- docs/adr/0017, docs/architecture/modules-and-templates.md, hosting-and-cells.md (provisioning)
- MASTER-PLAN §5

## Scope
**In:**
- **Templates** (YAML in `packages/modules/templates/`): general retail, fancy/gift, mobile phones, computers, hardware/building, electrical, electronics, cosmetics, pharmacy. Each covers modules, settings, tax classes, units, roles, keymap, document templates, sample categories, custom fields (e.g. cosmetics labelling fields) and report favourites.
- **Tenant config YAML:**
  - export/import of all configuration (not transactional data);
  - schema-validated;
  - diff preview before apply;
  - secrets excluded.
- **Provisioning wizard** (platform tools): customer details → hosting option + cell → template → licence → branding → first owner invite → agent provision call (T06) → checklist.
- **Automated provisioning tests (CI):**
  1. For each template, provision a fresh customer DB.
  2. Apply the template.
  3. Run core journeys with configuration only:
     - create product;
     - GRN;
     - sell offline and sync;
     - reverse;
     - shift close;
     - invoice;
     - report.
  4. Then run the isolation suite.
- **Lint rule:** bans tenant id literals, tenant slugs, and `if (tenant…)`-style branching in application code (Semgrep + custom rule), with an allowlist for tests.

**Out:** self-service signup.

## Deliverables
- `packages/modules/templates/*.yaml` (9 templates) and the tenant config YAML schema with export/import + diff.
- Platform provisioning wizard in admin, calling the agent.
- CI provisioning test job (per template) and the no-customer-code lint rule.

## Acceptance criteria
- [ ] All 9 templates provision and pass the journey suite in CI (nightly full; PR runs a subset).
- [ ] Config YAML round-trip (export → import into an empty tenant) gives identical effective settings.
- [ ] A new customer on a Compass cell and on a fresh self-owned VPS is provisioned and selling in < 1 day with zero code changes (timed rehearsal recorded).
- [ ] The lint rule fails a fixture with a tenant-specific branch.
- [ ] Isolation suite passes on top of every template.

## Tests
- CI provisioning tests per template, YAML schema tests, lint fixtures.

## Docs to update
- docs/manuals/developer/06-adding-a-module.md (templates section)
- docs/manuals/developer/11-provisioning-customers.md (wizard, YAML)
- docs/manuals/support/01-onboarding-playbook.md (create: provisioning steps)
- docs/architecture/modules-and-templates.md
