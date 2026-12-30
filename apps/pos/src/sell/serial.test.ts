import { describe, expect, it } from "vitest";
import { checkSerial, type SerialCheckContext, serialsComplete } from "./serial.js";

function ctx(over: Partial<SerialCheckContext> = {}): SerialCheckContext {
  return { type: "imei", localStatus: "available", inCart: new Set(), ...over };
}

describe("checkSerial", () => {
  it("accepts a valid IMEI (Luhn)", () => {
    expect(checkSerial("490154203237518", ctx())).toEqual({ ok: true, value: "490154203237518" });
  });

  it("rejects a malformed IMEI", () => {
    expect(checkSerial("1234", ctx())).toEqual({ ok: false, reason: "invalid-format" });
  });

  it("rejects a serial already sold in the last sync", () => {
    expect(checkSerial("490154203237518", ctx({ localStatus: "sold" }))).toEqual({
      ok: false,
      reason: "already-sold",
    });
  });

  it("rejects a serial already captured in this cart", () => {
    expect(checkSerial("490154203237518", ctx({ inCart: new Set(["490154203237518"]) }))).toEqual({
      ok: false,
      reason: "duplicate-in-cart",
    });
  });

  it("accepts a free-form serial and trims it", () => {
    expect(checkSerial("  SN-ABC-01 ", ctx({ type: "serial" }))).toEqual({
      ok: true,
      value: "SN-ABC-01",
    });
  });

  it("allows an unknown serial through (true conflict resolved on sync, C5)", () => {
    expect(checkSerial("490154203237518", ctx({ localStatus: "unknown" })).ok).toBe(true);
  });
});

describe("serialsComplete", () => {
  it("needs one serial per whole unit", () => {
    expect(serialsComplete(1, 2)).toBe(false);
    expect(serialsComplete(2, 2)).toBe(true);
  });
});
