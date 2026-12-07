import { isKnownPermission } from "@comdigit/modules";
import { describe, expect, it } from "vitest";
import { checkRoutes } from "./registry/check.js";
import { allRoutes } from "./routes.js";

/**
 * T09 acceptance: every registered route declares a permission that is a known
 * entry in the catalogue (`@comdigit/modules`). Enumerating the registry here
 * means a route can never ship requiring a typo'd or ungoverned permission — the
 * guard enforces deny-by-default against exactly this catalogue.
 */
describe("route registry permissions", () => {
  it("passes the registry contract (module/permission/rateClass/schemas)", () => {
    expect(checkRoutes(allRoutes)).toEqual([]);
  });

  it("every route's permission is a governed catalogue key", () => {
    const unknown = allRoutes.map((r) => r.permission).filter((p) => !isKnownPermission(p));
    expect(unknown).toEqual([]);
  });

  it("there is at least one route (registry wired)", () => {
    expect(allRoutes.length).toBeGreaterThan(0);
  });
});
