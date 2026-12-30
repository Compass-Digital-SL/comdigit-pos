import { describe, expect, it } from "vitest";
import type { Operator } from "./overrides.js";
import { canDispenseRx, type RxDraft, rxBlocked, validateRx } from "./rx.js";

function draft(over: Partial<RxDraft> = {}): RxDraft {
  return {
    prescriber: "Dr Silva",
    patient: "A. Perera",
    reference: "RX-100",
    date: "2026-12-30",
    ...over,
  };
}

describe("validateRx", () => {
  it("accepts a complete record and trims fields", () => {
    const r = validateRx(draft({ prescriber: "  Dr Silva  " }));
    expect(r.ok && r.record.prescriber).toBe("Dr Silva");
  });

  it("lists every missing required field", () => {
    const r = validateRx({ prescriber: "", patient: "", reference: "", date: "bad" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.missing).toEqual(["prescriber", "patient", "reference", "date"]);
  });

  it("rejects a non-ISO date", () => {
    const r = validateRx(draft({ date: "30/12/2026" }));
    expect(r.ok).toBe(false);
  });

  it("keeps an optional photo reference", () => {
    const r = validateRx(draft({ photoRef: "blob:rx-1" }));
    expect(r.ok && r.record.photoRef).toBe("blob:rx-1");
  });
});

describe("Rx permission and blocking", () => {
  const op = (perms: string[]): Operator => ({
    staffId: "c1",
    permissions: new Set(perms),
    discountCeiling: { maxLinePpm: 0, maxOrderPpm: 0 },
  });

  it("canDispenseRx tracks the permission", () => {
    expect(canDispenseRx(op(["pharmacy.dispense_rx"]))).toBe(true);
    expect(canDispenseRx(op([]))).toBe(false);
  });

  it("rxBlocked is true for an Rx-only line with no record", () => {
    expect(rxBlocked(true, undefined)).toBe(true);
    expect(
      rxBlocked(true, { prescriber: "x", patient: "y", reference: "z", date: "2026-12-30" }),
    ).toBe(false);
    expect(rxBlocked(false, undefined)).toBe(false);
  });
});
