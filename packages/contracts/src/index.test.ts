import { expect, it, describe as itDescribe } from "vitest";
import { packageName, describe as pkgDescribe } from "./index.js";

itDescribe("@comdigit/contracts", () => {
  it("reports its package name", () => {
    expect(pkgDescribe()).toBe(packageName);
    expect(packageName).toBe("@comdigit/contracts");
  });
});
