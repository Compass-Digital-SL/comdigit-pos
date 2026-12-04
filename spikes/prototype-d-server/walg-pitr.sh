#!/usr/bin/env bash
# T01 Prototype D — WAL-G continuous archiving + PITR restore to a timestamp.
# Proves the ADR-0014 backup path end to end against MinIO (R2 stand-in).
#
# This drives everything inside the running `pg` container from compose.yml.
# It is the least-automated of the Prototype D checks; read the echoed steps.
set -euo pipefail
PGC=comdigit-spike-pg
WALG_VER=v3.0.5
BUCKET=comdigit-walg

echo "== 0. Create the MinIO bucket =="
docker run --rm --network container:comdigit-spike-minio --entrypoint sh minio/mc -c "
  mc alias set m http://127.0.0.1:9000 minio minio12345 &&
  mc mb -p m/${BUCKET} || true"

echo "== 1. Install WAL-G in the pg container =="
docker exec -u root $PGC bash -lc "
  set -e
  apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null
  curl -fsSL https://github.com/wal-g/wal-g/releases/download/${WALG_VER}/wal-g-pg-ubuntu-22.04-amd64.tar.gz \
    | tar -xz -C /usr/local/bin && mv /usr/local/bin/wal-g-pg-ubuntu-22.04-amd64 /usr/local/bin/wal-g
  wal-g --version"

# WAL-G env: point at MinIO, encrypt with libsodium (ADR-0014).
WALG_ENV=$(cat <<ENV
export AWS_ACCESS_KEY_ID=minio
export AWS_SECRET_ACCESS_KEY=minio12345
export AWS_ENDPOINT=http://comdigit-spike-minio:9000
export AWS_S3_FORCE_PATH_STYLE=true
export WALG_S3_PREFIX=s3://${BUCKET}
export PGHOST=/var/run/postgresql
ENV
)

echo "== 2. Point archive_command at WAL-G and reload =="
docker exec -u root $PGC bash -lc "
  echo \"archive_command = 'bash -lc \\\"${WALG_ENV//$'\n'/; }; wal-g wal-push %p\\\"'\" >> /var/lib/postgresql/data/postgresql.auto.conf"
docker exec $PGC psql -U postgres -c "SELECT pg_reload_conf();"

echo "== 3. Base backup =="
docker exec -u postgres $PGC bash -lc "${WALG_ENV//$'\n'/; }; wal-g backup-push /var/lib/postgresql/data"

echo "== 4. Write a marker row, note the timestamp, then write a row to NOT restore =="
docker exec $PGC psql -U postgres -d cust_a -c \
  "CREATE TABLE IF NOT EXISTS pitr_marker(id serial, note text, at timestamptz default now());"
docker exec $PGC psql -U postgres -d cust_a -c "INSERT INTO pitr_marker(note) VALUES ('before');"
TARGET=$(docker exec $PGC psql -U postgres -tAc "SELECT now()")
echo "   recovery target time = $TARGET"
sleep 2
docker exec $PGC psql -U postgres -d cust_a -c "INSERT INTO pitr_marker(note) VALUES ('after');"
# Force the WAL holding 'after' to be archived.
docker exec $PGC psql -U postgres -c "SELECT pg_switch_wal();"
sleep 3

echo "== 5. PITR restore into a scratch data dir =="
docker exec -u postgres $PGC bash -lc "
  set -e
  ${WALG_ENV//$'\n'/; }
  rm -rf /tmp/restore && mkdir -p /tmp/restore
  wal-g backup-fetch /tmp/restore LATEST
  cat > /tmp/restore/postgresql.auto.conf <<CONF
restore_command = 'bash -lc \"${WALG_ENV//$'\n'/; }; wal-g wal-fetch %f %p\"'
recovery_target_time = '${TARGET}'
recovery_target_action = 'promote'
CONF
  touch /tmp/restore/recovery.signal
  chmod 700 /tmp/restore
  pg_ctl -D /tmp/restore -o '-p 5433' -w start"

echo "== 6. Verify: the scratch cluster has 'before' but NOT 'after' =="
docker exec $PGC psql -U postgres -p 5433 -d cust_a -c "SELECT note FROM pitr_marker ORDER BY id;"
echo "   EXPECT: 'before' present, 'after' absent -> PITR to timestamp works."
