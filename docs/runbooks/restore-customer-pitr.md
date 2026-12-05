# Runbook: restore one customer to a point in time (PITR)

Use when one customer's data was damaged by a known bad action (e.g. a mass
mistaken import) and you must recover the DB **as it was at time T**, keeping
everything up to T. On a shared cell the cluster's WAL is shared, so PITR is done
into a **scratch cluster**, then the one database is exported and restored back.
Target RTO ≤ 1 h for the single customer (ADR-0014).

## Preconditions
- WAL-G base backups + WAL archive exist for the cell (default config).
- You have a scratch host or a second Postgres 18 container with enough disk.
- You know `<slug>` and the recovery target time `T` (UTC).

## Steps

1. **Pick the base backup** at or before `T`.
   ```bash
   wal-g backup-list                       # choose the latest LATEST_BEFORE_T
   ```

2. **Restore the base into a scratch cluster**, then set a recovery target.
   ```bash
   # In a clean PGDATA on the scratch cluster:
   wal-g backup-fetch "$PGDATA" LATEST_BEFORE_T
   cat > "$PGDATA/recovery.signal" <<'EOF'
   EOF
   # postgresql.auto.conf:
   #   restore_command = 'wal-g wal-fetch %f %p'
   #   recovery_target_time = '<T>'
   #   recovery_target_action = 'promote'
   pg_ctl -D "$PGDATA" start      # replays WAL up to T, then promotes
   ```

3. **Export just the one customer's DB** from the scratch cluster.
   ```bash
   pg_dump -h scratch -Fc "db_<slug>" -f "/tmp/<slug>-pitr.dump"
   ```

4. **Restore that dump** onto the live cell over the customer's DB (writes frozen
   first), exactly as in [restore-customer-dump.md](restore-customer-dump.md)
   steps 1, 3 and 4:
   ```bash
   docker compose -f /opt/comdigit/customers/<slug>/compose.yml stop api worker
   cp /tmp/<slug>-pitr.dump /opt/comdigit/backups/<slug>/pitr.dump
   comdigit-agent restore <slug> pitr
   docker compose -f /opt/comdigit/customers/<slug>/compose.yml up -d api worker
   ```

5. **Terminal re-push + reconcile** (disaster-recovery.md "After any server
   restore"). Sales made between `T` and the incident are re-pushed from
   terminals (idempotent). Record actual RPO/RTO.

6. **Tear down the scratch cluster** and remove the temporary dumps.

## Notes
- Only this customer is affected; every other DB on the cell keeps serving.
- If the whole cell is gone (not just one DB), use
  [rebuild-cell.md](rebuild-cell.md).
