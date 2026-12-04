# ADR-0009: Staff auth (Better Auth), device enrolment and PIN
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
There are three kinds of actor:
- **Back-office users** (owners and admins, often on phones).
- **Cashiers** who switch quickly on a shared, sometimes offline, terminal.
- **Devices:** PCs and phones that must be revocable if lost.

## Decision
- **Staff identity:** Better Auth runs inside the API, with its tables in the customer's database.
  - Email and password, hashed with argon2id.
  - Email verification and password reset.
  - Sessions in httpOnly, Secure, SameSite cookies.
  - **TOTP 2FA required for Owner, Admin and Platform roles.**
  - Rate limits and lockout.
- **Admins invite users** by email and assign roles and locations.
- **Device enrolment:** an admin creates a terminal and gets a short-lived **pairing code or QR**. The device exchanges it for a device credential (a public key held by the device, or a long-lived secret stored hashed on the server). The device then gets short-lived access tokens with rotating refresh. Admins can **revoke** a device, and a revoked device **wipes its local data** at its next contact.
- **Cashier PIN:** 4–6 digits, verified **offline** on the terminal against a per-device salted hash (PBKDF2/argon2 with device-specific pepper), with lockout after failed attempts. Optional badge barcode login. A PIN unlocks the cashier session on an enrolled device; it is never a credential on its own.
- **Manager override:** for a restricted action the POS asks for a supervisor PIN (or a scanned badge). It creates a signed override record (who, what, why) that syncs and is audited.
- **Support impersonation:** needs the customer's consent token, is time-boxed and audited, and shows a visible banner.

## Consequences
- Auth works the same on cells, self-owned servers and managed-DB profiles, with no external auth vendor.
- A lost phone or PC can be cut off and wiped remotely.

## Alternatives considered
- **Supabase Auth:** ties every instance to Supabase. Rejected (ADR-0003).
- **Auth0 / Clerk:** per-user fees and an external dependency, and they don't work offline. Rejected.
