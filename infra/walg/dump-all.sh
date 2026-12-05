#!/usr/bin/env bash
# Nightly per-customer pg_dump (ADR-0014: custom format, encrypted, 30 daily +
# 12 monthly). One dump per database so a single customer can be restored
# independently (restore-customer-dump.md). Retention is enforced by R2 lifecycle
# rules; this script only produces and uploads.
set -euo pipefail

: "${PGHOST:=postgres}"
: "${PGUSER:=postgres}"
: "${WALG_LIBSODIUM_KEY:?encryption key required}" # provided via walg.env, root-only
OUT_DIR="/backups/nightly"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT_DIR"

# Every customer DB is named db_<slug> (ADR-0003). Dump each one.
mapfile -t dbs < <(psql -h "$PGHOST" -U "$PGUSER" -tAc \
  "SELECT datname FROM pg_database WHERE datname LIKE 'db\_%' ESCAPE '\\'")

for db in "${dbs[@]}"; do
  slug="${db#db_}"
  dest="$OUT_DIR/${slug}-${STAMP}.dump"
  echo "dumping ${db} -> ${dest}"
  # Encrypted at rest: pipe the custom-format dump through libsodium.
  pg_dump -h "$PGHOST" -U "$PGUSER" --format=custom "$db" \
    | wal-g st put - "dumps/${slug}/${slug}-${STAMP}.dump" --encrypt
done

echo "nightly dump complete: ${#dbs[@]} databases at ${STAMP}"
