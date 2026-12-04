---
id: T07
title: Staff identity and email
milestone: M2
fix_version: v0.2
size: M
components: [api]
labels: [security, module-identity]
depends_on: [T05]
prerequisites: []
jira: TBD
branch: feature/<jira>-staff-identity
---
# T07 — Staff identity and email

## Goal
Back-office staff can sign up by invitation, sign in, verify email, reset passwords and use TOTP 2FA through Better Auth inside the API. Email goes out through an adapter that uses the **customer's own** provider credentials.

## Read first
- docs/adr/0009-identity-staff-auth-device-pin.md, 0016
- docs/architecture/security.md (authentication, session rows)

## Scope
**In:**
- Better Auth configured for Postgres via Drizzle: email+password with argon2id (params per security.md), email verification, password reset, TOTP 2FA with recovery codes.
- Sessions with httpOnly/Secure/SameSite cookies, idle and absolute timeouts, a session list, revocation.
- Login rate limiting and lockout; no user enumeration.
- Breached-password check (k-anonymity, toggleable for offline installs).
- Email adapter interface + SMTP, Resend and Brevo implementations; templates via i18n; Mailpit for dev.
- `identity` module routes in the registry.

**Out:** roles and permissions (T09), invitations UI (T12), POS PINs (T20/T21).

## Deliverables
- `apps/api/src/modules/identity/*`, `packages/contracts/identity`, email adapter in `apps/api/src/modules/notifications/email/*`.
- A config flag `auth.require2fa` (enforcement per role comes in T09/T12).

## Acceptance criteria
- [ ] Sign-in, sign-out, verify email, reset password and 2FA enrol/verify/recovery work end to end against Postgres (integration tests).
- [ ] Reset and verify tokens are single-use, expire in ≤ 30 min and are stored hashed.
- [ ] 10 failed logins trigger a progressive delay or lockout; responses don't reveal whether an account exists.
- [ ] A password change revokes the user's other sessions.
- [ ] Email is sent through the configured adapter; credentials are never logged (redaction test).
- [ ] All identity routes are registered with rate class `auth`.

## Tests
- Integration tests for every flow; unit tests for the token utilities; a log redaction test.

## Docs to update
- docs/manuals/customer/02-users-and-roles.md (create: sign-in, 2FA, password reset sections)
- docs/architecture/security.md (authentication, session rows → done/partial)
