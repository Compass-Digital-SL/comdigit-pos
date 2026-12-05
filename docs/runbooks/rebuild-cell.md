# Runbook: rebuild a whole cell (or self-owned server)

Use when a cell/server is lost entirely. Target RTO ≤ 4 h for the whole cell
(ADR-0014). POS selling never stops meanwhile — terminals keep selling offline
and re-push after cut-over.

## Preconditions
- R2 backups reachable (WAL-G base + WAL, nightly dumps).
- The ops vault has this cell's secrets (superuser password, per-customer
  secrets, WAL-G key, Cloudflare Origin CA).
- The list of customers on the lost cell (from the fleet console, T39).

## Steps

1. **New VPS from the blueprint.** Create it from `infra/cloud-init/cell.yaml`
   (SSH key filled in). Wait for `final_message` (base ready). (~5–10 min.)

2. **Restore secrets** from the ops vault to their root-only paths:
   `/opt/comdigit/.env.cell`, `/opt/comdigit/walg/walg.env`,
   `/opt/comdigit/agent/agent.env`, the Caddy Origin CA, and each
   `/opt/comdigit/customers/<slug>/.env`.

3. **Start cell services** (Caddy, Postgres, WAL-G, admin, agent):
   ```bash
   docker compose -f infra/compose/compose.cell.yml --env-file /opt/comdigit/.env.cell up -d
   ```

4. **Restore the Postgres cluster from WAL-G (latest).** With an empty PGDATA:
   ```bash
   wal-g backup-fetch "$PGDATA" LATEST
   # recovery to latest: restore_command = 'wal-g wal-fetch %f %p', target = latest
   ```
   This brings back every customer database at once (RPO ≤ 5 min from the WAL
   archive). If WAL is unavailable, fall back to the latest per-customer nightly
   dumps (restore-customer-dump.md) — higher RPO.

5. **Re-apply routing + pg_hba.** For each customer, ensure its Caddy site file
   and the pg_hba rows exist (the agent re-writes these from
   `comdigit-agent provision <slug>` if a customer dir is missing; an existing
   DB is restored over, never dropped).

6. **Start each customer stack and health-check.**
   ```bash
   for slug in <slug1> <slug2> …; do
     docker compose -f /opt/comdigit/customers/$slug/compose.yml up -d
   done
   ```

7. **DNS cut-over.** Point the hostnames at the new VPS (Cloudflare proxied,
   TLS Full strict). Confirm the origin IP allowlist includes only Cloudflare.

8. **Terminals reconnect and re-push.** Each customer's server raises
   `resync_epoch`; terminals re-push recent sales (idempotent). Run the
   reconciliation report per customer and record actual RPO/RTO.

## Notes
- The release store and fleet DB are separate (their own backups); a cell
  rebuild does not touch them. If Compass ops itself is lost, see
  disaster-recovery.md "Compass ops … lost".
- Time this drill quarterly on a scratch VPS (ADR-0014 verification); log it in
  the fleet console.
