-- 0018_shift_grants — expand (T25)
--
-- 1. Grant the new shift permissions to the system roles of tenants seeded before
--    T25. Role permissions are rows copied from @comdigit/modules when a tenant is
--    seeded, so a new key reaches an existing tenant only through a migration.
--    Custom roles are the tenant's own and are left alone.
-- 2. A card tender still `uncertain` at close is stored for review even when the
--    cashier had no bank report, so an item may have no settlement.

-- RLS is forced on these tables and a migration has no tenant, so the owner would see
-- no rows. Lifted inside this transaction only.
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (tenant_id, role_id, permission)
SELECT r.tenant_id, r.id, g.permission
FROM roles r
JOIN (VALUES
  ('owner', 'shift.open'), ('owner', 'shift.read'),
  ('admin', 'shift.open'), ('admin', 'shift.read'),
  ('manager', 'shift.open'), ('manager', 'shift.read'),
  ('cashier', 'shift.open'),
  ('pharmacist', 'shift.open'),
  ('accountant', 'shift.read')
) AS g (role_key, permission) ON g.role_key = r.key
WHERE r.is_system
ON CONFLICT (tenant_id, role_id, permission) DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE card_settlement_items ALTER COLUMN settlement_id DROP NOT NULL;
