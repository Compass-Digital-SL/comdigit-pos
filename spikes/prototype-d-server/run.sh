#!/usr/bin/env bash
# T01 Prototype D — isolation + RLS checks. Run after `docker compose up -d`.
# Requires the postgres client (psql). Uses the published port 55432.
set -euo pipefail
PGHOST=127.0.0.1
PGPORT=55432
export PGPASSWORD

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILED=1; }
FAILED=0

echo "== 1. Cross-database access is refused =="
# app_a connects to cust_a fine...
PGPASSWORD=a_pw psql -h $PGHOST -p $PGPORT -U app_a -d cust_a -tAc "select 1" >/dev/null \
  && pass "app_a can connect to its own database cust_a" \
  || fail "app_a could not connect to cust_a"

# ...but app_a must NOT be able to connect to cust_b (CONNECT revoked).
if PGPASSWORD=a_pw psql -h $PGHOST -p $PGPORT -U app_a -d cust_b -tAc "select 1" >/dev/null 2>&1; then
  fail "app_a reached cust_b (isolation broken!)"
else
  pass "app_a is refused CONNECT to cust_b"
fi

# There is no dblink/postgres_fdw installed, so there is no cross-DB path.
if PGPASSWORD=a_pw psql -h $PGHOST -p $PGPORT -U app_a -d cust_a -tAc \
     "select count(*) from pg_extension where extname in ('dblink','postgres_fdw')" | grep -q '^0$'; then
  pass "no dblink / postgres_fdw extensions present"
else
  fail "a cross-database extension is installed"
fi

echo
echo "== 2. RLS FORCE with SET LOCAL under a pooled connection =="
# Simulate a connection pool: one physical connection reused for two requests
# with different tenants. SET LOCAL must scope each tenant to its own txn.
OUT=$(PGPASSWORD=a_pw psql -h $PGHOST -p $PGPORT -U app_a -d cust_a -tA <<'SQL'
-- request 1: tenant 1
BEGIN;
SET LOCAL app.tenant_id = '11111111-1111-1111-1111-111111111111';
SELECT 'r1_count=' || count(*) FROM products;
COMMIT;
-- request 2: tenant 2 on the SAME connection
BEGIN;
SET LOCAL app.tenant_id = '22222222-2222-2222-2222-222222222222';
SELECT 'r2_count=' || count(*) FROM products;
COMMIT;
-- request 3: no tenant set -> policy sees NULL -> zero rows
BEGIN;
SELECT 'r3_count=' || count(*) FROM products;
COMMIT;
-- cross-tenant write must be rejected by WITH CHECK
BEGIN;
SET LOCAL app.tenant_id = '11111111-1111-1111-1111-111111111111';
SAVEPOINT s;
INSERT INTO products (tenant_id, id, sku, price_minor)
  VALUES ('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'EVIL', 1);
RELEASE SAVEPOINT s;
SELECT 'r4=insert_allowed';
ROLLBACK;
SQL
) || true

echo "$OUT"
echo "$OUT" | grep -q 'r1_count=2' && pass "tenant 1 sees exactly its 2 rows"   || fail "tenant 1 row count wrong"
echo "$OUT" | grep -q 'r2_count=1' && pass "tenant 2 sees exactly its 1 row"    || fail "tenant 2 row count wrong"
echo "$OUT" | grep -q 'r3_count=0' && pass "no tenant set -> 0 rows (deny by default)" || fail "rows leaked with no tenant"
echo "$OUT" | grep -q 'r4=insert_allowed' && fail "cross-tenant INSERT was allowed" || pass "cross-tenant INSERT rejected by WITH CHECK"

echo
[ "$FAILED" = 0 ] && echo "VERDICT: PASS" || { echo "VERDICT: FAIL"; exit 1; }
