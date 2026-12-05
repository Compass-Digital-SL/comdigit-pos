import { describe, expect, it } from "vitest";
import { isValidTin, validateTenantTin } from "./tenancy.js";

describe("isValidTin", () => {
  it("accepts exactly 9 digits", () => {
    expect(isValidTin("123456789")).toBe(true);
  });

  it("rejects the wrong length or non-digits", () => {
    expect(isValidTin("12345678")).toBe(false); // 8
    expect(isValidTin("1234567890")).toBe(false); // 10
    expect(isValidTin("12345678A")).toBe(false);
    expect(isValidTin("")).toBe(false);
    expect(isValidTin("123 456 789")).toBe(false);
  });
});

describe("validateTenantTin", () => {
  it("requires a TIN when VAT-registered", () => {
    expect(validateTenantTin({ vatRegistered: true })).toEqual({ ok: false, reason: "missing" });
    expect(validateTenantTin({ vatRegistered: true, tin: "   " })).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("requires a 9-digit TIN when VAT-registered", () => {
    expect(validateTenantTin({ vatRegistered: true, tin: "12345" })).toEqual({
      ok: false,
      reason: "format",
    });
    expect(validateTenantTin({ vatRegistered: true, tin: "123456789" })).toEqual({ ok: true });
  });

  it("allows a non-VAT tenant to omit the TIN", () => {
    expect(validateTenantTin({ vatRegistered: false })).toEqual({ ok: true });
    expect(validateTenantTin({ vatRegistered: false, tin: null })).toEqual({ ok: true });
  });

  it("still enforces the format when a non-VAT tenant provides a TIN", () => {
    expect(validateTenantTin({ vatRegistered: false, tin: "bad" })).toEqual({
      ok: false,
      reason: "format",
    });
  });
});
