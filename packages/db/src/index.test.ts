import { describe, expect, it } from "vitest";
import { packageName } from "./index.js";

describe("@comdigit/db", () => {
  it("reports its package name", () => {
    expect(packageName).toBe("@comdigit/db");
  });
});
