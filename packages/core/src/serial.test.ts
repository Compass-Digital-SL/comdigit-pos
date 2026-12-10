import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  canSellSerial,
  isValidImei,
  luhnValid,
  type SerialStatus,
  validateSerial,
} from "./serial.js";

describe("luhnValid", () => {
  it("accepts known-good Luhn strings", () => {
    expect(luhnValid("79927398713")).toBe(true);
    // A valid 15-digit IMEI.
    expect(luhnValid("490154203237518")).toBe(true);
  });

  it("rejects a bad check digit", () => {
    expect(luhnValid("79927398714")).toBe(false);
  });

  it("rejects non-digits", () => {
    expect(luhnValid("4901A4203237518")).toBe(false);
    expect(luhnValid("")).toBe(false);
  });
});

describe("isValidImei", () => {
  it("accepts a 15-digit Luhn-valid IMEI", () => {
    expect(isValidImei("490154203237518")).toBe(true);
  });

  it("rejects the wrong length", () => {
    expect(isValidImei("49015420323751")).toBe(false); // 14
    expect(isValidImei("4901542032375180")).toBe(false); // 16
  });

  it("rejects a bad check digit", () => {
    expect(isValidImei("490154203237519")).toBe(false);
  });
});

describe("validateSerial", () => {
  it("accepts any non-empty plain serial", () => {
    expect(validateSerial("serial", "SN-ABC-123")).toEqual({ ok: true });
  });

  it("rejects an empty serial", () => {
    expect(validateSerial("serial", "   ")).toEqual({ ok: false, reason: "empty" });
  });

  it("validates IMEI format", () => {
    expect(validateSerial("imei", "490154203237518")).toEqual({ ok: true });
    expect(validateSerial("imei", "123")).toEqual({ ok: false, reason: "imei-format" });
  });
});

describe("canSellSerial", () => {
  it("allows selling only in-stock or returned units", () => {
    expect(canSellSerial("in_stock")).toBe(true);
    expect(canSellSerial("returned")).toBe(true);
    expect(canSellSerial("sold")).toBe(false);
    expect(canSellSerial("rma")).toBe(false);
    expect(canSellSerial("in_transit")).toBe(false);
    expect(canSellSerial("written_off")).toBe(false);
  });

  it("property: a sold unit is never sellable", () => {
    const statuses: SerialStatus[] = [
      "in_stock",
      "sold",
      "returned",
      "in_transit",
      "rma",
      "written_off",
    ];
    fc.assert(
      fc.property(fc.constantFrom(...statuses), (s) => {
        if (s === "sold") return canSellSerial(s) === false;
        return typeof canSellSerial(s) === "boolean";
      }),
    );
  });
});
