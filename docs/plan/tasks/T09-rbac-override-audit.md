---
id: T09
title: RBAC, manager override and audit log
milestone: M2
fix_version: v0.2
size: L
components: [api, db]
labels: [security, module-access]
depends_on: [T08]
prerequisites: []
jira: TBD
branch: feature/<jira>-rbac-override-audit
---
# T09 — RBAC, manager override and audit log

## Goal
Granular permissions, system and custom roles scoped to locations, manager override tokens for the POS, and an append-only audit log for every sensitive action.

## Read first
- docs/adr/0009, 0016
- MASTER-PLAN §5 (roles and permissions), docs/architecture/security.md (access control, audit)

## Scope
**In:**
- A permission catalogue in `packages/modules` (namespaced, e.g. `sales.void`, `sales.reverse`, `sales.refund`, `price.override`, `discount.line`, `discount.order`, `cash.no_sale`, `credit.over_limit`, `loyalty.adjust`, `pharmacy.dispense_rx`, `users.manage`, `settings.manage`, `reports.view`, …).
- System roles: Owner, Admin, Manager, Cashier, Stock Keeper, Accountant, Pharmacist. Custom roles.
- Role assignment per membership, scoped to all or specific locations.
- The permission guard replaces the T05 stub. Discount limits per role (max % / amount).
- **Manager override:**
  1. The POS or back office requests a token for `{action, context}`.
  2. A supervisor authenticates (password online, or PIN on POS).
  3. The token is single-use, 60 s TTL, bound to the action and the context hash.
  4. Its use is audited.
- `audit_log`: append-only (UPDATE/DELETE revoked) with actor, impersonator, action, entity, before/after summary, reason, ip/terminal, and a hash chain per tenant (tamper evidence).
- An audit query API.

**Out:** UI for roles and users (T12); POS PIN storage (T20).

## Deliverables
- The `access` and `audit` modules; `/me/permissions`; an audit helper `audit.record()` used by later tasks.

## Acceptance criteria
- [ ] Every registered route enforces its permission; deny by default (tests enumerate the registry).
- [ ] Location-scoped roles can't read or write other locations' data (tests).
- [ ] Override token: reuse fails, a different action fails, expiry after 60 s fails, a successful use is audited with both identities.
- [ ] The app role can't UPDATE or DELETE `audit_log`; a broken hash chain is detected by a verification job.
- [ ] Discount limit exceeded → requires an override (core rule hook ready for T14).
- [ ] Permission check overhead ≤ 1 ms p95 (cached per request).

## Tests
- Integration, a permission matrix test (role × route), audit immutability test.

## Docs to update
- docs/manuals/customer/02-users-and-roles.md (roles, permissions, overrides)
- docs/architecture/security.md (access control, audit rows)
