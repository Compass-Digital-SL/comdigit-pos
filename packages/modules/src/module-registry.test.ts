import { describe, expect, it } from "vitest";
import {
  ALWAYS_ON_MODULE_IDS,
  dependentsOf,
  getModule,
  isLicensableModule,
  LICENSABLE_MODULE_IDS,
  MODULES,
  missingDependencies,
  resolveDependencies,
} from "./module-registry.js";
import { isKnownPermission } from "./permissions.js";

describe("module registry", () => {
  it("has the R1 licensable catalogue and the always-on spine", () => {
    expect(LICENSABLE_MODULE_IDS).toContain("pos-core");
    expect(LICENSABLE_MODULE_IDS).toContain("pharmacy");
    expect(ALWAYS_ON_MODULE_IDS).toEqual(
      expect.arrayContaining(["identity", "tenancy", "access", "audit", "settings"]),
    );
  });

  it("always-on modules are never licensable", () => {
    for (const id of ALWAYS_ON_MODULE_IDS) expect(isLicensableModule(id)).toBe(false);
    for (const id of LICENSABLE_MODULE_IDS) expect(isLicensableModule(id)).toBe(true);
  });

  it("every module's dependencies and permissions are governed", () => {
    for (const mod of MODULES) {
      for (const dep of mod.dependsOn)
        expect(getModule(dep), `dep ${dep} of ${mod.id}`).toBeDefined();
      for (const perm of mod.permissions) {
        expect(isKnownPermission(perm), `perm ${perm} of ${mod.id}`).toBe(true);
      }
    }
  });

  it("resolveDependencies returns the transitive closure", () => {
    // pharmacy → batches-expiry, customers
    expect(resolveDependencies(["pharmacy"])).toEqual(
      expect.arrayContaining(["pharmacy", "batches-expiry", "customers"]),
    );
    // customer-credit → customers
    expect(resolveDependencies(["customer-credit"])).toEqual(["customer-credit", "customers"]);
  });

  it("resolveDependencies throws on an unknown module", () => {
    expect(() => resolveDependencies(["nope"])).toThrow(/unknown module/);
  });

  it("missingDependencies reports deps that are off", () => {
    expect(missingDependencies("customer-credit", new Set())).toEqual(["customers"]);
    expect(missingDependencies("customer-credit", new Set(["customers"]))).toEqual([]);
  });

  it("dependentsOf reports enabled modules that need the target", () => {
    const enabled = new Set(["customers", "customer-credit", "loyalty"]);
    expect(dependentsOf("customers", enabled).sort()).toEqual(["customer-credit", "loyalty"]);
    expect(dependentsOf("loyalty", enabled)).toEqual([]);
  });
});
