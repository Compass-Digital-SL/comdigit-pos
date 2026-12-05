# Runbook: backups (what runs, where it lands)

Design: ADR-0014. This runbook is the operator's index; the three restore
scenarios have their own runbooks (linked below). T39 adds the weekly automated
restore test and the quarterly drill.

## What is backed up

| Data | Mechanism | Frequency | Where |
|---|---|---|---|
| Customer DBs (WAL) | WAL-G `wal-push` (`archive_command`) | continuous (`archive_timeout 60s`) | R2 `s3://comdigit-backups/<cell>/` |
| Customer DBs (base) | WAL-G `backup-push` | nightly + pre-update (agent) | R2 (same prefix) |
| Each customer DB | `pg_dump -Fc`, libsodium-encrypted | nightly 02:15 + on demand | R2 `dumps/<slug>/` |
| Agent/server config | agent export (no secrets) | on change | R2 |
| Secrets | sealed export to the ops vault | on provision/rotation | offline vault |

All R2 objects are encrypted (WAL-G libsodium; `WALG_LIBSODIUM_KEY` in
`walg.env`, root-only). Retention (7-day PITR, 30 daily, 12 monthly) is enforced
by R2 lifecycle rules on the bucket.

## On-demand backup of one customer

```bash
comdigit-agent backup <slug>     # WAL-G base push + encrypted pg_dump; prints the dump id
```

The agent also takes a **pre-update backup** automatically before every update
(ADR-0004), so a failed update can roll the DB back.

## Verify a backup exists

```bash
# WAL-G view of base backups for a scope:
WALG_SCOPE=<slug> wal-g backup-list
# Nightly dumps for a customer:
aws s3 ls "s3://comdigit-backups/<cell>/dumps/<slug>/" --endpoint-url "$AWS_ENDPOINT"
```

## Choosing a restore path

| Situation | Runbook | Target RTO |
|---|---|---|
| One DB lost / corrupt, latest state acceptable | [restore-customer-dump.md](restore-customer-dump.md) | ≤ 1 h |
| One customer needs a point in time (bad import, etc.) | [restore-customer-pitr.md](restore-customer-pitr.md) | ≤ 1 h |
| Whole cell or server lost | [rebuild-cell.md](rebuild-cell.md) | ≤ 4 h |

After any restore, follow **"After any server restore"** in
`docs/architecture/disaster-recovery.md` (raise `resync_epoch`, run the
reconciliation report, record actual RPO/RTO).
