# Disaster recovery

Targets and backup design: ADR-0014. Procedures are in `docs/runbooks/`:
[backup-restore.md](../runbooks/backup-restore.md) (index),
[restore-customer-dump.md](../runbooks/restore-customer-dump.md),
[restore-customer-pitr.md](../runbooks/restore-customer-pitr.md),
[rebuild-cell.md](../runbooks/rebuild-cell.md) — written in T06; the weekly
automated restore test and the quarterly drill are completed in T39.

## What is backed up
| Data | Method | Frequency | Retention | Where |
|---|---|---|---|---|
| Customer DBs (self-hosted) | WAL-G WAL archive | continuous (`archive_timeout` 60 s) | 7-day PITR window | R2 bucket per cell (encrypted) |
| Customer DBs (self-hosted) | WAL-G base backup | nightly | 7 days | R2 |
| Each customer DB | `pg_dump -Fc`, encrypted | nightly | 30 daily + 12 monthly | R2 `dumps/<customer>/` |
| Files (logos, product images) | R2 versioning / MinIO replication | continuous | 30 days of versions | R2 |
| Server config (compose, Caddy, agent state; **not** secrets) | agent export | on change | 30 versions | R2 |
| Secrets | sealed export to the Compass ops vault | on provisioning / rotation | current + previous | offline vault |
| POS terminals | local DB + journal + pre-update backup; 30 days of synced sales kept | continuous | 30 days | on device |
| Fleet console DB | `pg_dump` | nightly | 30 daily | R2 (separate account) |

## Targets
| Scope | RPO | RTO |
|---|---|---|
| Back-office data, self-hosted | ≤ 5 min | ≤ 4 h (whole server/cell), ≤ 1 h (one customer from dump) |
| Back-office data, managed-DB profile | ≤ 24 h | ≤ 4 h |
| POS sales | ≈ 0 (terminals re-push) | selling never stops (offline) |

## Scenarios and procedures
| Scenario | Procedure (runbook) |
|---|---|
| One customer's data corrupted by a bad action (e.g. mass mistaken import) | `restore-customer-pitr.md`: PITR the cell into a scratch cluster at time T, `pg_dump` the one DB, restore it as the customer's DB, terminals re-push. |
| One customer DB lost | `restore-customer-dump.md`: latest nightly dump + WAL replay if same cell, or dump only. |
| Whole cell or server lost | `rebuild-cell.md`: new VPS from the blueprint → restore the cluster from WAL-G (latest) → restore secrets from the vault → DNS cut-over → terminals reconnect and re-push. |
| R2 unavailable | Backups queue locally (disk threshold alarm); selling unaffected. |
| Compass ops (fleet console, release store) lost | Agents keep running on their current version; restore the fleet DB from dump; the release store from R2 versioning or a rebuild from CI tags. |
| Terminal's local DB corrupt | Safe mode → rebuild from server snapshot + journal (T21, T40). |

## After any server restore
1. The server raises `resync_epoch`; terminals re-push every sale newer than the restore point. Idempotency removes duplicates.
2. Run the **reconciliation report**: sales count and totals per terminal per day, before versus after the incident. They must match the terminal-reported totals.
3. Record the actual RPO and RTO in the incident record.

## Verification
- **Weekly automated restore test** per customer (agent): restore the latest dump into a scratch container, run row counts and checksums, and report to the fleet console. A failure alerts Compass ops.
- **Quarterly manual drill:** a full cell rebuild on a scratch VPS, timed against RTO and recorded in the fleet console.
- The T44 chaos suite includes "server restored to T-1h" with re-push verification.
