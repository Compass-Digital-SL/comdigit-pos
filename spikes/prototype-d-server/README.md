# Prototype D — server (Postgres 18, isolation, RLS, WAL-G PITR)

Validates the server-side risks for ADR-0003 (database-per-customer),
ADR-0005 (RLS) and ADR-0014 (backups/PITR).

## Prerequisites
- Docker daemon running.
- `psql` client on PATH (for `run.sh`). On Windows, the Postgres client or
  `docker exec` both work.

## Run

```bash
docker compose -f compose.yml up -d        # Postgres 18 + MinIO (R2 stand-in)
bash run.sh                                 # isolation + RLS checks
bash walg-pitr.sh                           # WAL-G base backup + PITR restore
docker compose -f compose.yml down -v       # clean up
```

## What each check proves
| Check | Acceptance criterion |
|---|---|
| `run.sh` §1 | Cross-database access is refused: `app_a` connects to `cust_a`, is refused CONNECT to `cust_b`, and no `dblink`/`postgres_fdw` exists. |
| `run.sh` §2 | RLS FORCE + `SET LOCAL app.tenant_id` isolates tenants on a **reused** (pooled) connection; no-tenant = 0 rows; cross-tenant INSERT rejected by `WITH CHECK`. |
| `walg-pitr.sh` | WAL-G archives WAL + base backup to MinIO, then restores to a chosen timestamp: the scratch cluster has the `before` row and not the `after` row. |

## Status in this environment
The Docker daemon was **not running** and could not be started from the
sandboxed shell (the lean-ctx allowlist blocks the launchers). These scripts
are written and reviewed but **not yet executed here**. Run them on a machine
with Docker up; expected output is described inline in each script.

## Notes / decisions surfaced
- `wal_level=replica` + `archive_timeout=60s` matches ADR-0014's ≤5 min RPO.
- Real R2 swaps MinIO for `AWS_ENDPOINT=https://<acct>.r2.cloudflarestorage.com`.
- libsodium encryption (`WALG_LIBSODIUM_KEY`) is added in the ops blueprint (T06);
  omitted here to keep the spike's moving parts minimal.
