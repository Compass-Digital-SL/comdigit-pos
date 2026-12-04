---
id: T29
title: Digital receipts (WhatsApp/SMS/link)
milestone: M4
fix_version: v0.4
size: M
components: [pos-mobile, pos-desktop, api]
labels: [mobile, offline, module-digital-receipts]
depends_on: [T23, T26]
prerequisites:
  - A Sri Lankan SMS gateway test account (customer-owned credentials model) for gateway SMS tests
jira: TBD
branch: feature/<jira>-digital-receipts
---
# T29 — Digital receipts (WhatsApp/SMS/link)

## Goal
Send a receipt without paper, **even offline**: a receipt image/PDF rendered on the device and shared to WhatsApp, a `wa.me` link, the **phone's own SMS app**, a gateway SMS once online, or a hosted receipt link.

## Read first
- docs/adr/0013 (digital receipts)
- docs/architecture/regulatory.md (VAT-9), security.md (privacy)

## Scope
**In:**
- Render the receipt to PNG/PDF on device (from the T26 HTML renderer), offline.
- Share options after payment: **WhatsApp** (share sheet with the image/PDF; or a `wa.me/<number>?text=` summary), **SMS intent** (`sms:` with the summary + link if synced), **gateway SMS** (queued in the outbox, sent by the server once online), **email** (if an address is on file), **print**.
- Hosted receipt link `/r/<code>`: unguessable code (≥ 128-bit), valid once the sale has synced; a privacy-minimal public page (no customer details beyond the receipt); rate-limited.
- Customer receipt preference (print / WhatsApp / SMS / none) stored per customer; default per terminal.
- SMS gateway adapter interface + one Sri Lankan gateway implementation using **customer-owned credentials**; templates via i18n.
- Desktop POS: the same options (WhatsApp Web link, gateway SMS, email).

**Out:** WhatsApp Business API automatic sending (R2).

## Deliverables
- On-device receipt image/PDF rendering; share, `wa.me` and SMS-intent actions.
- Notifications module: SMS gateway adapter interface + one Sri Lankan gateway; outbox-driven sending.
- Public receipt page `/r/<code>` (rate-limited) and customer receipt preferences.

## Acceptance criteria
- [ ] In airplane mode on Android: a receipt image is generated and shared to WhatsApp (queued by WhatsApp), and an SMS intent opens with the summary.
- [ ] A gateway SMS queued offline is sent exactly once after sync (idempotent).
- [ ] Receipt link codes are unguessable; the public page leaks no personal data; rate limit applies.
- [ ] Customer preference is applied automatically on the next sale.
- [ ] Works on desktop (link/SMS/email) and phone (all options).

## Tests
- Unit (link codes, templates), integration (gateway SMS idempotency), mobile E2E with a mocked share API.

## Docs to update
- docs/manuals/customer/06-phone-pos-and-power-cuts.md (digital receipts)
- docs/manuals/customer/05-desktop-pos.md (receipt options)
