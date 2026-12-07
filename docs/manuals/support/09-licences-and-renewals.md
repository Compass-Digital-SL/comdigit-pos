# Licences and renewals

COMDIGIT POS is licensed with a **one-time, Ed25519-signed licence file** per
customer instance (ADR-0010). There are no subscriptions. This page is for
Compass support and ops.

## What a licence records

- customer id and instance id;
- the **licensed modules** (licensable ones; the always-on spine is implicit);
- **limits**: locations, terminals (desktop **and** phone together), users;
- `serviceUntil` — the support/service period end (purchase + 3 months, extended
  by renewals);
- `hostingUntil` — Compass-hosted customers only, or null;
- `expiresAt` — the hard expiry of the licence document;
- the update `channel` (`staging`/`beta`/`stable`/`security-only`).

## How verification works

The API embeds the Compass **public** key and verifies the licence **offline**
at install and on read. A licence with any byte changed fails verification and is
rejected. The **private** signing key lives offline at Compass — it is never in
the repo, never shipped to an instance. A deployment may pin its own public key
via the `LICENCE_PUBLIC_KEY` setting (so Compass can rotate without a rebuild).

## Issuing / signing a licence (offline)

Until the fleet console UI (T39), licences are signed with the CLI:

```
# one-time: generate the signing key pair (keep the private key OFFLINE)
node scripts/licence/licence-sign.mjs keygen --out-dir /secure/keys

# sign a licence payload
node scripts/licence/licence-sign.mjs sign \
  --payload customer.json --key /secure/keys/licence-private.pem --out licence.json
```

Build the modules package once first (`pnpm --filter @comdigit/modules build`).
The payload JSON matches the licence fields above; see the file header for an
example. The resulting `licence.json` is installed on the instance.

## Installing / replacing

`POST /licence` with the signed document, as a **Compass platform admin** (the
`licence.install` permission is held by no tenant role — not even the Owner).
Installing is audited. A new install replaces the previous licence (history is
kept). With **no** licence installed, the instance runs in **demo mode**: small
limits (1 location, 2 terminals, 3 users), `pos-core` only.

## Lapse policy (proposed; see PROGRESS "Open decisions")

- **Service expiry:** reminders at 30 / 7 / 1 days; after expiry the instance
  moves to the `security-only` channel and paid support pauses. The back office
  shows a banner. **Selling, sync and export keep working** — the system raises
  only a `support_expired` flag, never a block.
- **Hosting-fee expiry (Compass-hosted):** reminders → 30-day grace → back office
  read-only (POS keeps selling) → after 90 further days with notice, a full data
  export is handed over and the instance is archived.

## Renewals

A renewal is a **new signed licence** with a later `serviceUntil` (and/or more
modules or higher limits). Sign it and install it; the `support_expired` flag
clears on install.
