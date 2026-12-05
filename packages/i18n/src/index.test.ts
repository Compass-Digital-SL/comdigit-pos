import { expect, it, describe as itDescribe } from "vitest";
import { hasMessage, packageName, describe as pkgDescribe, t } from "./index.js";

itDescribe("@comdigit/i18n", () => {
  it("reports its package name", () => {
    expect(pkgDescribe()).toBe(packageName);
    expect(packageName).toBe("@comdigit/i18n");
  });

  it("resolves a message and interpolates placeholders", () => {
    expect(t("email.verify.subject", { appName: "COMDIGIT POS" })).toBe(
      "Confirm your COMDIGIT POS email",
    );
    const body = t("email.reset.body", { appName: "POS", name: "Jane", minutes: 30 });
    expect(body).toContain("Jane");
    expect(body).toContain("30 minutes");
  });

  it("leaves an unknown placeholder untouched and falls back to the key", () => {
    expect(t("email.verify.action", {})).toBe("Confirm email");
    expect(t("no.such.key")).toBe("no.such.key");
    expect(t("email.verify.body", { appName: "POS" })).toContain("{name}");
  });

  it("knows which messages exist", () => {
    expect(hasMessage("email.verify.subject")).toBe(true);
    expect(hasMessage("nope")).toBe(false);
  });
});
