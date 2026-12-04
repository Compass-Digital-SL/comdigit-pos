---
id: T12
title: User management and platform tools
milestone: M2
fix_version: v0.2
size: M
components: [admin, api]
labels: [security, module-access]
depends_on: [T09, T11]
prerequisites: []
jira: TBD
branch: feature/<jira>-user-management
---
# T12 — User management and platform tools

## Goal
Admins invite and manage users, roles, locations and POS PINs. Compass platform staff can provide **consented, time-boxed, audited** support impersonation.

## Read first
- docs/adr/0009
- MASTER-PLAN §5 (roles), docs/architecture/security.md (impersonation)

## Scope
**In:**
- Users list, invite by email (role + locations), resend/cancel invite, edit roles and location scope, deactivate/reactivate, reset 2FA (admin with audit), set or reset POS PIN (stored per device after sync, T20).
- Roles page: system roles (read-only), custom roles (permission picker by module, discount limits).
- **2FA enforcement** for Owner/Admin/Platform.
- **Support impersonation:**
  1. Tenant owner/admin grants consent (duration ≤ 4 h).
  2. Platform staff start a session.
  3. A banner shows; all actions are audited with the impersonator.
  4. The session auto-expires.
- Audit log viewer (filter by actor, action, date).

**Out:** fleet console (T39).

## Deliverables
- Admin pages (responsive), API routes, emails (invite).

## Acceptance criteria
- [ ] An invited user can sign up only through the invite link; the link expires (7 days).
- [ ] Deactivating a user revokes sessions and POS PINs at the next terminal sync.
- [ ] Owner/Admin can't use the app until 2FA is set up.
- [ ] Impersonation without consent is impossible; with consent it auto-expires and every action shows both identities in the audit log.
- [ ] Every page passes at 360 px, tablet and desktop; keyboard-only operation works.
- [ ] Privilege escalation tests: a Manager can't grant permissions they don't hold.

## Tests
- Integration (invite, deactivate, escalation), Playwright E2E (invite → accept → sign in → 2FA).

## Docs to update
- docs/manuals/customer/02-users-and-roles.md (users, invites, roles, PINs)
- docs/manuals/support/05-remote-support-and-diagnostics.md (create: impersonation procedure)
