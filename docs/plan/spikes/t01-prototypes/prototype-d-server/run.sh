#!/usr/bin/env bash
# T01 Prototype D — isolation + RLS checks. Run after `docker compose up -d pg`.
# Self-contained: routes psql through `docker exec` so no host psql is needed.
set -uo pipefail
PGC=comdigit-spike-pg
FAILED=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILED=1; }
qa() { docker exec -e PGPASSWORD=a_pw "$PGC" psql -h 127.0.0.1 -U app_a "$@"; }

echo "== 1. Cross-database access is refused =="
qa -d cust_a -tAc "select 1" >/dev/null 2>&1 \
  && pass "app_a can connect to its own database cust_a" \
  || fail "app_a could not connect to cust_a"
if qa -d cust_b -tAc "select 1" >/dev/null 2>&1; then
  fail "app_a reached cust_b (isolation broken!)"
else
  pass "app_a is refused CONNECT to cust_b"
fi
EXT=$(docker exec "$PGC" psql -U postgres -d cust_a -tAc \
  "select count(*) from pg_extension where extname in ('dblink','postgres_fdw')")
[ "$(echo "$EXT" | tr -d '[:space:]')" = "0" ] \
  && pass "no dblink / postgres_fdw extensions present" \
  || fail "a cross-database extension is installed"

echo
echo "== 2. RLS FORCE with SET LOCAL on one reused (pooled) connection =="
OUT=$(docker exec -i -e PGPASSWORD=a_pw "$PGC" psql -h 127.0.0.1 -U app_a -d cust_a -tA <<'SQL' 2>&1
BEGIN; SET LOCAL app.tenant_id='11111111-1111-1111-1111-111111111111'; SELECT 'r1_count='||count(*) FROM products; COMMIT;
BEGIN; SET LOCAL app.tenant_id='22222222-2222-2222-2222-222222222222'; SELECT 'r2_count='||count(*) FROM products; COMMIT;
BEGIN; SELECT 'r3_count='||count(*) FROM products; COMMIT;
BEGIN; SET LOCAL app.tenant_id='11111111-1111-1111-1111-111111111111';
INSERT INTO products(tenant_id,id,sku,price_minor) VALUES('22222222-2222-2222-2222-222222222222',gen_random_uuid(),'EVIL',1);
SELECT 'r4=insert_allowed'; ROLLBACK;
SQL
)
echo "$OUT"
echo "$OUT" | grep -q 'r1_count=2' && pass "tenant 1 sees exactly its 2 rows"            || fail "tenant 1 row count wrong"
echo "$OUT" | grep -q 'r2_count=1' && pass "tenant 2 sees exactly its 1 row"             || fail "tenant 2 row count wrong"
echo "$OUT" | grep -q 'r3_count=0' && pass "no tenant set -> 0 rows (deny by default)"   || fail "rows leaked / errored with no tenant"
echo "$OUT" | grep -q 'r4=insert_allowed' && fail "cross-tenant INSERT was allowed"      || pass "cross-tenant INSERT rejected by RLS policy"

echo
[ "$FAILED" = 0 ] && echo "VERDICT: PASS" || { echo "VERDICT: FAIL"; exit 1; }
