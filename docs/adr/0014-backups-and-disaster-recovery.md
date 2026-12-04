# ADR-0014: Backups and disaster recovery targets
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
Each customer has their own database on a Compass cell or a self-owned server (ADR-0003). The team chose not to pay for managed PITR add-ons, because Supabase PITR costs about $115/mo per project. Point-of-sale data is also held on terminals, which helps recovery.

## Decision
- **Self-hosted Postgres (default for cells and self-owned servers):**
  - **WAL-G** archives WAL continuously to R2 (`archive_timeout = 60s`), with nightly base backups. Encrypted with libsodium; keys held by Compass ops (cells) or escrowed with the customer (self-owned).
  - A **nightly per-customer `pg_dump`** (custom format, encrypted) for single-customer restore and data portability.
  - **Retention:** 7-day PITR window; 30 daily and 12 monthly backups.
- **Managed-DB profile** (Supabase / DigitalOcean Managed): provider daily backups plus our nightly dumps to R2 (30 daily, 12 monthly).
- **Terminals:** every terminal keeps **30 days of synced sales** and **re-pushes** them after a server restore. Pushes are idempotent (ADR-0007), so duplicates are impossible. Terminals also keep the local journal and pre-update DB snapshots (ADR-0006).
- **Targets:**

| Scope | RPO | RTO |
|---|---|---|
| Back-office data, self-hosted | ≤ 5 min | ≤ 4 h whole cell or server; ≤ 1 h single customer from dump |
| Back-office data, managed-DB profile | ≤ 24 h | ≤ 4 h |
| POS sales (any profile) | ≈ 0 (terminal re-push) | — |
| Compass ops (fleet console, release store) | ≤ 24 h (nightly dump; R2 versioning) | ≤ 8 h |

- **Verification:** the agent runs a **weekly automated restore** into a scratch container and checks row counts and checksums. Compass runs a **quarterly manual drill**, with results logged in the fleet console. Restore runbooks live in `docs/runbooks/`.

## Consequences
- Near-PITR protection at almost no cost (R2 storage only).
- Restoring one customer to a point in time on a shared cell means restoring the cell's PITR into a scratch cluster and then exporting that one database. This is documented and drilled.

## Alternatives considered
- **Supabase PITR add-on:** about $115/mo per project. Rejected on cost.
- **Daily dumps only:** RPO 24 h for back-office data. Rejected for the self-hosted default.
