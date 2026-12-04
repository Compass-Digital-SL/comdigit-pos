#!/usr/bin/env bash
# T01 Prototype D — WAL-G continuous archiving + PITR restore to a timestamp.
# Proves the ADR-0014 backup path end to end. Uses WAL-G's local FILESYSTEM
# backend (WALG_FILE_PREFIX); for production, swap it for the S3 backend:
#   export WALG_S3_PREFIX=s3://<bucket>
#   export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... AWS_ENDPOINT=https://<acct>.r2.cloudflarestorage.com AWS_S3_FORCE_PATH_STYLE=true
# ...the backup-push / wal-push / backup-fetch / wal-fetch calls are identical.
#
# Validated 2026-12-04 against postgres:18 (see results-2026-12-04.md).
# Run after: docker compose up -d pg
set -euo pipefail
PGC=comdigit-spike-pg
WALG_VER=v3.0.5
PREFIX=/walg
# On Git Bash set MSYS_NO_PATHCONV=1 so "/walg" is not rewritten to a Windows path.

echo "== 1. Install WAL-G + prepare the backend dir =="
docker exec -u root "$PGC" bash -c "
  set -e
  apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null
  curl -fsSL https://github.com/wal-g/wal-g/releases/download/${WALG_VER}/wal-g-pg-ubuntu-22.04-amd64.tar.gz -o /tmp/w.tgz
  tar -xzf /tmp/w.tgz -C /usr/local/bin && mv /usr/local/bin/wal-g-pg-ubuntu-22.04-amd64 /usr/local/bin/wal-g
  mkdir -p ${PREFIX} && chown postgres:postgres ${PREFIX}
  wal-g --version"

echo "== 2. archive_command via ALTER SYSTEM (NOT the command line — a -c setting would override it) =="
docker exec "$PGC" psql -U postgres -c \
  "ALTER SYSTEM SET archive_command = 'WALG_FILE_PREFIX=${PREFIX} wal-g wal-push %p';"
docker exec "$PGC" psql -U postgres -c "SELECT pg_reload_conf();"

echo "== 3. Base backup =="
docker exec -u postgres "$PGC" bash -lc \
  "export WALG_FILE_PREFIX=${PREFIX}; wal-g backup-push \"\$(psql -U postgres -tAc 'SHOW data_directory' | tr -d '[:space:]')\""

echo "== 4. Marker 'before', capture target, then 'after' (must NOT survive restore) =="
docker exec "$PGC" psql -U postgres -d cust_a -c \
  "CREATE TABLE IF NOT EXISTS pitr_marker(id serial, note text, at timestamptz default now());"
docker exec "$PGC" psql -U postgres -d cust_a -c "INSERT INTO pitr_marker(note) VALUES ('before');"
TARGET=$(docker exec "$PGC" psql -U postgres -tAc "SELECT now()")
echo "   recovery_target_time = $TARGET"
sleep 2
docker exec "$PGC" psql -U postgres -d cust_a -c "INSERT INTO pitr_marker(note) VALUES ('after');"
docker exec "$PGC" psql -U postgres -c "SELECT pg_switch_wal();" >/dev/null
sleep 4

echo "== 5. Restore base into a scratch dir, replay to the target, promote on :5433 =="
PGCTL=$(docker exec "$PGC" bash -lc 'ls /usr/lib/postgresql/*/bin/pg_ctl | head -1')
docker exec -u postgres "$PGC" bash -lc "
  set -e
  export WALG_FILE_PREFIX=${PREFIX}
  rm -rf /tmp/restore && mkdir -p /tmp/restore && chmod 700 /tmp/restore
  wal-g backup-fetch /tmp/restore LATEST >/dev/null
  cat > /tmp/restore/postgresql.auto.conf <<CONF
restore_command = 'WALG_FILE_PREFIX=${PREFIX} wal-g wal-fetch %f %p'
recovery_target_time = '${TARGET}'
recovery_target_action = 'promote'
CONF
  touch /tmp/restore/recovery.signal
  ${PGCTL} -D /tmp/restore -o '-p 5433' -w -t 90 start || true"

echo "== 6. Verify: scratch cluster has 'before' but NOT 'after' =="
docker exec "$PGC" psql -U postgres -p 5433 -d cust_a -tAc "SELECT note FROM pitr_marker ORDER BY id"
echo "   EXPECT: only 'before' -> PITR to the chosen timestamp works."
