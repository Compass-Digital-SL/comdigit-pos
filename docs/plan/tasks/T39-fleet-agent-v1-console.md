---
id: T39
title: "Fleet: agent v1 and fleet console"
milestone: M6
fix_version: v0.6
size: L
components: [agent, infra, admin]
labels: [ops, security]
depends_on: [T06, T10]
prerequisites: []
jira: TBD
branch: feature/<jira>-fleet-agent-console
---
# T39 — Fleet: agent v1 and fleet console

## Goal
Compass can run many customers safely: **agent v1** handles multi-customer cells, channels, maintenance windows, per-customer backups, rollback, restore tests and heartbeat. The **fleet console** manages cells, customers, versions, health, backups, **licences, service periods and hosting renewals**. Desktop and Android update channels are controlled from the same place.

## Read first
- docs/adr/0004, 0010, 0014, 0015
- docs/architecture/hosting-and-cells.md, disaster-recovery.md

## Scope
**In:**
- **Agent v1:**
  - Per-customer channel and maintenance window; staggered updates across a cell.
  - Pre-update backup per customer; rollback per customer.
  - **Weekly automated restore test** per customer (scratch container, counts/checksums).
  - **Heartbeat** (versions, health, backup status, restore test result, terminal health counts; **no business data**), signed.
  - Channel freeze honouring; secret rotation; disk/backup alarms.
- **Fleet console** (`apps/fleet`, Compass staff only, 2FA required):
  - Cells (capacity, customers, health).
  - Customers: hosting option, channel, window, version, last backup, last restore test, terminals online/unsynced.
  - Channel promotion (staging → beta → stable) and **freeze**.
  - **Licence issuing** (offline signing workflow), **service period end**, **hosting renewals** with reminders (30/7/1 days) and the **lapse policy states** (as configured once management confirms).
  - Audit log.
- Desktop (Tauri updater) and Android (Play staged rollout notes) channel mapping per customer.

**Out:** billing/invoicing of fees (handled in Compass's accounting system); customer self-service portal.

## Deliverables
- `apps/agent` v1: multi-customer scheduling, maintenance windows, restore tests, signed heartbeat, freeze handling.
- `apps/fleet`: fleet console (cells, customers, channels, versions, health, backups, licences, service periods, renewals).
- Reminder jobs and lapse-policy states.

## Acceptance criteria
- [ ] A cell with 3 customers on different channels and windows updates each only inside its window; one failing customer rolls back without affecting the others.
- [ ] Weekly restore tests run and report; a deliberately corrupted backup raises an alert.
- [ ] Heartbeat contains no business data (schema test) and is signature-verified.
- [ ] Channel freeze stops all agents from moving past the frozen version within one poll interval.
- [ ] Licence issuing produces a file the API accepts; reminders fire at 30/7/1 days (time-travel test).
- [ ] Fleet console requires 2FA and is reachable only from allowed networks or behind Cloudflare Access.

## Tests
- Agent state machine tests, integration on a multi-customer test cell, console E2E.

## Docs to update
- docs/manuals/developer/12-fleet-operations.md (create)
- docs/manuals/support/07-backup-and-restore.md, 09-licences-and-renewals.md
- docs/architecture/disaster-recovery.md (verification)
