# Prototype D — server (Postgres 18, isolation, RLS, WAL-G PITR)

Validates the server-side risks for ADR-0003 (database-per-customer),
ADR-0005 (RLS) and ADR-0014 (backups/PITR).

## Prerequisites
- Docker daemon running.
- `psql` client on PATH (for `run.sh`). On Windows, the Postgres client or
  `docker exec` both work.

## Run

```bash
docker compose -f compose.yml up -d pg      # Postgres 18
bash run.sh                                 # isolation + RLS checks (via docker exec)
bash walg-pitr.sh                           # WAL-G base backup + PITR restore (local FS backend)
docker compose -f compose.yml down -v       # clean up
```
No host `psql` is needed — both scripts route through `docker exec`. On Git Bash,
`export MSYS_NO_PATHCONV=1` first so `/walg` is not rewritten to a Windows path.

## What each check proves
| Check | Acceptance criterion |
|---|---|
| `run.sh` §1 | Cross-database access is refused: `app_a` connects to `cust_a`, is refused CONNECT to `cust_b`, and no `dblink`/`postgres_fdw` exists. |
| `run.sh` §2 | RLS FORCE + `SET LOCAL app.tenant_id` isolates tenants on a **reused** (pooled) connection; no-tenant = 0 rows; cross-tenant INSERT rejected by the RLS policy. |
| `walg-pitr.sh` | WAL-G archives WAL + base backup, then restores to a chosen timestamp: the scratch cluster has the `before` row and not the `after` row. |

## Status — EXECUTED 2026-12-04, all PASS
Run against `postgres:18` in Docker 29.9.3 on the dev PC. Full output and the
three real issues the spike caught (PG18 data-dir convention, command-line vs
`ALTER SYSTEM` for `archive_command`, and the RLS empty-string bug) are in
[`results-2026-12-04.md`](results-2026-12-04.md).

## Notes / decisions surfaced
- `wal_level=replica` + `archive_timeout=60s` matches ADR-0014's ≤5 min RPO.
- WAL-G ran against a **local filesystem backend** here; production swaps it for
  R2 (`WALG_S3_PREFIX` + `AWS_ENDPOINT=https://<acct>.r2.cloudflarestorage.com`)
  with no code change.
- libsodium encryption (`WALG_LIBSODIUM_KEY`) is added in the ops blueprint (T06).
