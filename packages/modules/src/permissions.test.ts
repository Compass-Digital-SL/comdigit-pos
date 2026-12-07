import { describe, expect, it } from "vitest";
import {
  assignablePermissionKeys,
  getPermission,
  isKnownPermission,
  isSelfServicePermission,
  PERMISSION_KEYS,
  PERMISSIONS,
} from "./permissions.js";
import { isSystemRoleKey, SYSTEM_ROLES, systemRole, systemRolePermissionKeys } from "./roles.js";

describe("permission catalogue", () => {
  it("has unique, namespaced keys", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z]+(\.[a-z_]+)+$/);
  });

  it("recognises its own keys and rejects strangers", () => {
    expect(isKnownPermission("sales.void")).toBe(true);
    expect(isKnownPermission("sales.explode")).toBe(false);
    expect(getPermission("sales.void")?.sensitive).toBe(true);
  });

  it("marks self-service permissions", () => {
    expect(isSelfServicePermission("access.me.read")).toBe(true);
    expect(isSelfServicePermission("sales.void")).toBe(false);
  });

  it("exposes exactly the assignable keys", () => {
    const assignable = new Set(assignablePermissionKeys());
    for (const p of PERMISSIONS) expect(assignable.has(p.key)).toBe(p.assignable);
  });

  it("PERMISSION_KEYS mirrors the catalogue", () => {
    expect(PERMISSION_KEYS).toEqual(PERMISSIONS.map((p) => p.key));
  });
});

describe("system roles", () => {
  it("defines the seven system roles", () => {
    expect(SYSTEM_ROLES.map((r) => r.key)).toEqual([
      "owner",
      "admin",
      "manager",
      "cashier",
      "stock_keeper",
      "accountant",
      "pharmacist",
    ]);
  });

  it("Owner expands to every assignable permission", () => {
    expect(new Set(systemRolePermissionKeys("owner"))).toEqual(new Set(assignablePermissionKeys()));
  });

  it("every role grants only assignable, known permissions", () => {
    const assignable = new Set(assignablePermissionKeys());
    for (const r of SYSTEM_ROLES) {
      for (const key of systemRolePermissionKeys(r.key)) {
        expect(isKnownPermission(key)).toBe(true);
        expect(assignable.has(key)).toBe(true);
      }
    }
  });

  it("cashier is tightly scoped and limited", () => {
    const cashier = systemRole("cashier");
    expect(cashier?.discountLimits.maxLinePpm).toBe(50_000); // 5%
    expect(systemRolePermissionKeys("cashier")).not.toContain("sales.void");
    expect(systemRolePermissionKeys("cashier")).toContain("sales.sell");
  });

  it("validates role keys", () => {
    expect(isSystemRoleKey("manager")).toBe(true);
    expect(isSystemRoleKey("wizard")).toBe(false);
    expect(systemRolePermissionKeys("manager")).toContain("price.override");
  });
});
