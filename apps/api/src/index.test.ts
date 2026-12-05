import { describe, expect, it } from "vitest";
import { allRoutes, packageName } from "./index.js";

describe("@comdigit/api", () => {
  it("exposes its package name and the registry routes", () => {
    expect(packageName).toBe("@comdigit/api");
    expect(allRoutes.length).toBeGreaterThan(0);
  });
});
