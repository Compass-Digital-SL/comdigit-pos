# ADR-0010: One-time licence, service periods, no subscriptions
- **Status:** Accepted. The lapse policy is pending management confirmation.
- **Date:** 2026-12-04

## Context
Compass sells a **one-time licence** that includes **3 months of free service**. There are no subscriptions. Compass-hosted customers pay a **yearly hosting fee**; self-owned customers pay their cloud provider. The system must know what each customer bought, while never harming the shop's ability to trade.

## Decision
- The fleet console (T39) issues an **Ed25519-signed licence file** per customer instance. It records:
  - customer and instance id;
  - licensed **modules**;
  - limits: locations, terminals (desktop and phone), users;
  - `service_until` (purchase date + 3 months, extended by support renewals);
  - `hosting_until` (Compass-hosted only);
  - update channel eligibility.
- The API verifies the licence **offline** at startup and daily. Unlicensed modules are hidden and their routes return `403 module_not_licensed`. Limits are enforced on create (e.g. a new terminal).
- **Selling is never blocked** by licence, service or hosting status: POS selling, sync and data export always work.
- **Proposed lapse policy (to be confirmed by management):**
  - **Service expiry:** reminders at 30, 7 and 1 days. After expiry the instance moves to the `security-only` update channel; features stop updating and paid support is unavailable.
  - **Hosting-fee expiry (Compass-hosted):** reminders at 30, 7 and 1 days → 30-day grace → back office becomes **read-only** (POS keeps selling and syncing) → after 90 more days with notice, the customer receives a full data export and the instance is archived.
- Licence changes are audited and pushed by the agent, or uploaded manually for offline sites.

## Consequences
- No payment integration is needed for licensing. Fees are invoiced outside the system, and the console tracks status and reminders.
- Tampering on self-owned servers is deterred by the signature check, not prevented. The licence agreement is the legal control.

## Alternatives considered
- **Subscription billing:** rejected by the business model.
- **Hard lockout on expiry:** harms the shop and creates legal risk. Rejected.
