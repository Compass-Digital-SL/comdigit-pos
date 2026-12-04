---
id: T20
title: Sync server and device enrolment
milestone: M4
fix_version: v0.4
size: L
components: [api, core]
labels: [offline, security, module-sync]
depends_on: [T08, T14, T17]
prerequisites: []
jira: TBD
branch: feature/<jira>-sync-server
---
# T20 — Sync server and device enrolment

## Goal
Implement the server side of the normative sync protocol: enrolment and pairing for PCs and phones, device credentials with revoke and wipe, snapshot/pull/push, idempotent command processing, the **conflict rules C1–C15**, quarantine, protocol versioning and terminal health.

## Read first
- docs/architecture/sync-protocol.md (**normative**, all of it)
- docs/adr/0006, 0007, 0009

## Scope
**In:**
- Endpoints `/sync/v1/*` (enrol, token, snapshot, pull, push, health, config) per sync-protocol §3.
- Pairing codes / QR; device keys; rotating refresh + 15-min access tokens; revoke → `410` + wipe instruction.
- Staff + PIN distribution: per-device salted argon2id hashes delivered via pull. PIN set/reset from T12 flows through.
- Pull scopes and cursors; snapshot paging with gzip; tombstones.
- Push: ordered processing per terminal, `sync_commands` dedup table, gap hold (10 min), result statuses.
- A command handler registry: command types register handlers. This task delivers the framework + `customer.upsert` (C7 merge) + `shift.*` stubs. Sales handlers land in T23; others in their tasks.
- Quarantine store + API (list, fix-and-replay, void-with-reason, audited).
- Protocol N/N-1 support and `426` for older.
- `resync_epoch` for post-restore re-push.
- Terminal health ingestion + views data (unsynced count/age, version, clock offset, last self-check).

**Out:** POS client (T21), sale ingestion (T23).

## Deliverables
- `apps/api/src/modules/sync/*`, `packages/contracts/sync/*` (command schemas, versioned).
- **Conflict test matrix** from sync-protocol §8, as automated tests (rows whose handlers arrive later are marked `todo` and owned by T23–T25/T31/T32).

## Acceptance criteria
- [ ] Every row of the sync-protocol §8 matrix that applies to this task passes; the rest exist as pending tests with an owner.
- [ ] Replaying a push batch → `duplicate` for all commands, no side effects.
- [ ] A seq gap is held, then applied after the window with a `sequence_gap` record; filling the gap within the window clears it.
- [ ] A revoked device can push pending commands once, then receives wipe; further calls → 410.
- [ ] N-1 protocol clients are served; N-2 → 426.
- [ ] Pull of 10k rows ≤ 3 s; push of 200 commands ≤ 2 s on the staging cell.
- [ ] Device tokens are hashed at rest; rotation invalidates the previous refresh token.

## Tests
- Integration tests for each endpoint; conflict matrix tests; a load test with 200 simulated terminals (k6, reduced).

## Docs to update
- docs/architecture/sync-protocol.md (any clarifications, never rule changes without ADR)
- docs/manuals/developer/07-pos-client-and-sync.md (create: server side)
- docs/architecture/security.md (device credential rows)
