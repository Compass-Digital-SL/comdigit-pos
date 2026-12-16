import { describe, expect, it } from "vitest";
import { isValidPpm, PPM, PPM_NUMBER, percentToPpm, ppmToPercent } from "./rates.js";

describe("rates", () => {
  it("has PPM constants", () => {
    expect(PPM).toBe(1_000_000n);
    expect(PPM_NUMBER).toBe(1_000_000);
  });

  it("converts percent to ppm and back", () => {
    expect(percentToPpm(18)).toBe(180_000);
    expect(percentToPpm(2.5)).toBe(25_000);
    expect(percentToPpm(100)).toBe(1_000_000);
    expect(ppmToPercent(180_000)).toBe(18);
    expect(ppmToPercent(25_000)).toBe(2.5);
  });

  it("rejects a non-finite percent", () => {
    expect(() => percentToPpm(Number.NaN)).toThrow(RangeError);
    expect(() => percentToPpm(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("validates ppm", () => {
    expect(isValidPpm(180_000)).toBe(true);
    expect(isValidPpm(0)).toBe(true);
    expect(isValidPpm(-1)).toBe(false);
    expect(isValidPpm(1.5)).toBe(false);
  });
});
