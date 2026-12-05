# Runbook: restore one customer from a dump

Use when a single customer's database is lost or corrupt and the **latest nightly
state is acceptable** (or the newest dump plus terminal re-push is enough).
Target RTO ≤ 1 h (ADR-0014). For a point in time, use
[restore-customer-pitr.md](restore-customer-pitr.md) instead.

## Preconditions
- The cell is up and Postgres is healthy.
- You know the customer `<slug>` and have R2 read access (`walg.env`).

## Steps

1. **Freeze writes** for this customer: stop its API/worker so nothing writes
   while you restore.
   ```bash
   docker compose -f /opt/comdigit/customers/<slug>/compose.yml stop api worker
   ```

2. **Fetch the dump** (latest nightly, or a specific id). Dumps are encrypted;
   WAL-G decrypts on fetch.
   ```bash
   aws s3 ls "s3://comdigit-backups/<cell>/dumps/<slug>/" --endpoint-url "$AWS_ENDPOINT"
   wal-g st get "dumps/<slug>/<slug>-<STAMP>.dump" /opt/comdigit/backups/<slug>/restore.dump --decrypt
   ```

3. **Restore** into the customer's database. `--clean --if-exists` drops and
   recreates objects; the roles and the empty DB must already exist (they do if
   the customer was provisioned on this cell; otherwise run
   `comdigit-agent provision <slug>` first, then restore over it).
   ```bash
   comdigit-agent restore <slug> restore      # pg_restore --clean --if-exists --dbname=db_<slug>
   ```

4. **Restart** the customer and health-check.
   ```bash
   docker compose -f /opt/comdigit/customers/<slug>/compose.yml up -d api worker
   docker compose -f /opt/comdigit/customers/<slug>/compose.yml exec -T api \
     node -e "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1))"
   ```

5. **Terminal re-push + reconcile.** The server raises `resync_epoch`; terminals
   re-push sales newer than the dump (idempotent, so no duplicates). Run the
   reconciliation report (disaster-recovery.md "After any server restore") and
   record the actual RPO/RTO in the incident record.

## Notes
- If the same cell still has the WAL archive, you can replay WAL after the dump
  to reduce data loss — that is the PITR path; see the PITR runbook.
- Never `DROP DATABASE` a customer to "start clean": transactional data is never
  deleted (CLAUDE.md). Restore over the existing DB.
