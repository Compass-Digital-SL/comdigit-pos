import { describe, expect, it } from "vitest";
import { endpoints, packageName } from "./index.js";

describe("@comdigit/sdk", () => {
  it("reports its package name", () => {
    expect(packageName).toBe("@comdigit/sdk");
  });

  it("exposes the generated endpoint manifest", () => {
    expect(endpoints.length).toBeGreaterThan(0);
    for (const e of endpoints) {
      expect(e.path.startsWith("/")).toBe(true);
      expect(["GET", "POST", "PUT", "PATCH", "DELETE"]).toContain(e.method);
    }
  });
});
