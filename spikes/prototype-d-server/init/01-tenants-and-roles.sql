-- T01 Prototype D — database-per-customer isolation (ADR-0003, ADR-0005).
-- Two customers = two databases = two roles. Neither app role can reach the
-- other database, and PUBLIC cannot CONNECT.

CREATE DATABASE cust_a;
CREATE DATABASE cust_b;

CREATE ROLE app_a LOGIN PASSWORD 'a_pw' NOBYPASSRLS;
CREATE ROLE app_b LOGIN PASSWORD 'b_pw' NOBYPASSRLS;

-- Lock both databases down, then grant each app role only its own.
REVOKE CONNECT ON DATABASE cust_a FROM PUBLIC;
REVOKE CONNECT ON DATABASE cust_b FROM PUBLIC;
GRANT  CONNECT ON DATABASE cust_a TO app_a;
GRANT  CONNECT ON DATABASE cust_b TO app_b;
