---
id: T06
title: Hosting blueprint, Compass ops and agent v0
milestone: M1
fix_version: v0.1
size: L
components: [infra, agent]
labels: [security, ops]
depends_on: [T03, T05]
prerequisites:
  - Cloudflare account (DNS for the product domain, R2 buckets, API token)
  - DigitalOcean (or chosen VPS provider) account for the Compass staging/demo cell
  - A product domain
  - An offline place (password manager or hardware key) for the release signing key
jira: TBD
branch: feature/<jira>-hosting-blueprint-agent
---
# T06 — Hosting blueprint, Compass ops and agent v0

## Goal
Make one server blueprint that runs a **cell** (1..N customers, each with its own DB), a signed release store, and **agent v0**, which updates the Compass staging cell automatically on every merge.

## Read first
- docs/adr/0003, 0004, 0014, 0015
- docs/architecture/hosting-and-cells.md, disaster-recovery.md

## Scope
**In:**
- `infra/cloud-init/` (Ubuntu LTS hardening: SSH keys only, ufw, unattended-upgrades, fail2ban, Docker).
- `infra/compose/` templates: caddy, admin (placeholder), api/worker per customer, postgres 18, walg.
- Caddy config generated per customer.
- WAL-G to R2 with encryption; nightly per-DB `pg_dump`.
- Release bundle build in CI: images saved by digest + manifest, **signed with Ed25519** (signing step guarded per ADR-0015), uploaded to R2 per channel.
- **Agent v0:** poll the manifest → verify the signature → pre-update backup → load images → migrate → swap → health → rollback on failure; provision/deprovision a customer on the cell.
- Compass staging cell live with the `staging` channel.
- Runbooks: backup, restore single customer, rebuild cell.

**Out:** maintenance windows, fleet console, heartbeat UI, restore tests (T39); full agent multi-customer scheduling (T39).

## Deliverables
- `apps/agent` v0 (CLI + daemon) with commands `provision`, `deprovision`, `update`, `backup`, `restore`, `rotate-secret`.
- A `bundle.yml` workflow: on merge to `main`, build, sign, upload, and publish to channel `staging`.
- `docs/runbooks/backup-restore.md`, `restore-customer-dump.md`, `restore-customer-pitr.md`, `rebuild-cell.md`.

## Acceptance criteria
- [ ] Fresh VPS + cloud-init + agent bootstrap → a working cell in ≤ 30 min (timed, documented).
- [ ] Two demo customers on the staging cell with separate DBs and roles; cross-DB access refused in production config.
- [ ] A merge to `main` updates staging automatically through the agent; the version is visible on `/health`.
- [ ] A deliberately failing migration/health check triggers **automatic rollback**; the previous version keeps serving.
- [ ] A tampered manifest or bundle (bad signature) is refused.
- [ ] WAL-G PITR restore of one customer and a dump restore are both performed and timed (≤ 1 h single customer).
- [ ] No secrets in the repo; per-customer secrets generated at provisioning and stored root-only.
- [ ] Origin accepts traffic only from Cloudflare; TLS Full (strict).

## Tests
- Agent unit tests (signature verify, rollback state machine); an end-to-end script against a local VM/compose run in CI (reduced).

## Docs to update
- docs/manuals/developer/11-provisioning-customers.md (create)
- docs/manuals/support/07-backup-and-restore.md (create)
- docs/architecture/hosting-and-cells.md, disaster-recovery.md
- docs/architecture/security.md (secrets, signing, edge rows)
