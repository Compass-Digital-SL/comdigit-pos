import type { CapabilitiesResponse } from "@comdigit/contracts";
import { describe, expect, it } from "vitest";
import { buildNavItems } from "./nav";

const base: CapabilitiesResponse = {
  userId: "u1",
  tenantId: "t1",
  locationId: "l1",
  isPlatformAdmin: false,
  permissions: [],
  discountLimits: { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null },
  canSetDefaultPrices: true,
  modules: ["catalog", "inventory", "settings"],
  limits: { locations: 1, terminals: 2, users: 3 },
  serviceStatus: "ok",
  settings: {},
};

// `label` returns the key so assertions can match on the stable i18n key.
const id = (key: string) => key;

describe("buildNavItems", () => {
  it("always shows the dashboard", () => {
    const items = buildNavItems({ ...base, modules: [] }, id);
    expect(items.map((i) => i.id)).toEqual(["dashboard"]);
  });

  it("hides items whose module is not enabled", () => {
    const items = buildNavItems(base, id);
    const ids = items.map((i) => i.id);
    expect(ids).toContain("catalog");
    expect(ids).toContain("inventory");
    // pos-core, customers, advanced-reports not enabled → hidden.
    expect(ids).not.toContain("sales");
    expect(ids).not.toContain("customers");
    expect(ids).not.toContain("reports");
  });

  it("hides a permission-gated item when the member lacks the permission", () => {
    const items = buildNavItems(base, id);
    expect(items.map((i) => i.id)).not.toContain("settings");
  });

  it("shows a permission-gated item when the member holds the permission", () => {
    const items = buildNavItems({ ...base, permissions: ["settings.read"] }, id);
    expect(items.map((i) => i.id)).toContain("settings");
  });

  it("shows every enabled-module item to a platform admin regardless of permissions", () => {
    const items = buildNavItems(
      { ...base, isPlatformAdmin: true, modules: ["catalog", "settings"], permissions: [] },
      id,
    );
    expect(items.map((i) => i.id)).toEqual(["dashboard", "catalog", "settings"]);
  });

  it("keeps the canonical order and resolves labels", () => {
    const items = buildNavItems(
      { ...base, modules: ["catalog", "inventory", "settings"], permissions: ["settings.read"] },
      (k) => k.replace("admin.nav.", "").toUpperCase(),
    );
    expect(items.map((i) => i.id)).toEqual(["dashboard", "catalog", "inventory", "settings"]);
    expect(items[0]?.label).toBe("DASHBOARD");
  });
});
