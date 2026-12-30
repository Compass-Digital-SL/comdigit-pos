import { describe, expect, it } from "vitest";
import { type HidKeyEvent, HidScannerDetector } from "./hid.js";

/** Feed a string as a fast scan burst, one key per `stepMs`, then a terminator. */
function scanBurst(
  detector: HidScannerDetector,
  code: string,
  { startAt = 1000, stepMs = 5, terminator = "Enter" } = {},
) {
  let t = startAt;
  for (const ch of code) {
    detector.push({ key: ch, timeStampMs: t });
    t += stepMs;
  }
  return detector.push({ key: terminator, timeStampMs: t });
}

describe("HidScannerDetector", () => {
  it("recognises a fast burst terminated by Enter as a scan", () => {
    const d = new HidScannerDetector();
    const result = scanBurst(d, "4006381333931");
    expect(result).toEqual({ kind: "scan", code: "4006381333931", terminator: "Enter" });
    expect(d.pending).toBe("");
  });

  it("treats slow (human) typing of the same digits as manual, not a scan", () => {
    const d = new HidScannerDetector();
    let t = 0;
    for (const ch of "4006381333931") {
      d.push({ key: ch, timeStampMs: t });
      t += 150; // 150 ms between keys — a fast human, still far above 35 ms
    }
    const result = d.push({ key: "Enter", timeStampMs: t + 150 });
    expect(result).toEqual({ kind: "terminator", key: "Enter" });
  });

  it("does not misfire when a short fast tail follows slow typing then Enter", () => {
    const d = new HidScannerDetector();
    // Human types slowly; each slow gap resets the burst to the latest char, so by
    // Enter only the final fast tail ("34") remains — below minScanLength → manual.
    d.push({ key: "1", timeStampMs: 0 });
    d.push({ key: "2", timeStampMs: 300 });
    d.push({ key: "3", timeStampMs: 600 });
    d.push({ key: "4", timeStampMs: 605 });
    const result = d.push({ key: "Enter", timeStampMs: 610 });
    expect(result.kind).toBe("terminator");
  });

  it("requires the terminator itself to arrive fast", () => {
    const d = new HidScannerDetector();
    let t = 0;
    for (const ch of "ABCDEF") {
      d.push({ key: ch, timeStampMs: t });
      t += 5;
    }
    // Burst was fast, but the operator pressed Enter much later.
    const result = d.push({ key: "Enter", timeStampMs: t + 500 });
    expect(result.kind).toBe("terminator");
  });

  it("accepts Tab as a terminator too (configurable suffix)", () => {
    const d = new HidScannerDetector();
    const result = scanBurst(d, "12345678", { terminator: "Tab" });
    expect(result).toEqual({ kind: "scan", code: "12345678", terminator: "Tab" });
  });

  it("rejects a burst shorter than minScanLength", () => {
    const d = new HidScannerDetector({ minScanLength: 4 });
    const result = scanBurst(d, "12"); // only 2 chars
    expect(result.kind).toBe("terminator");
  });

  it("reports each printable key as a char while buffering", () => {
    const d = new HidScannerDetector();
    expect(d.push({ key: "9", timeStampMs: 0 })).toEqual({ kind: "char", char: "9" });
    expect(d.pending).toBe("9");
  });

  it("breaks the burst on a control key so a later Enter is manual", () => {
    const d = new HidScannerDetector();
    for (const ch of "5901234") d.push({ key: ch, timeStampMs: 0 });
    expect(d.push({ key: "Backspace", timeStampMs: 1 })).toEqual({
      kind: "other",
      key: "Backspace",
    });
    const result = d.push({ key: "Enter", timeStampMs: 2 });
    expect(result.kind).toBe("terminator");
    expect(d.pending).toBe("");
  });

  it("handles back-to-back scans without bleeding state", () => {
    const d = new HidScannerDetector();
    expect(scanBurst(d, "11111111", { startAt: 0 })).toMatchObject({ kind: "scan" });
    expect(scanBurst(d, "22222222", { startAt: 10_000 })).toEqual({
      kind: "scan",
      code: "22222222",
      terminator: "Enter",
    });
  });

  it("works for a code128 serial of mixed printable ASCII", () => {
    const d = new HidScannerDetector();
    const result = scanBurst(d, "SN-2026-AB/01");
    expect(result).toMatchObject({ kind: "scan", code: "SN-2026-AB/01" });
  });

  it("honours a custom inter-key threshold", () => {
    const slow = new HidScannerDetector({ maxInterKeyMs: 200 });
    let t = 0;
    const evs: HidKeyEvent[] = [];
    for (const ch of "778899") {
      evs.push({ key: ch, timeStampMs: t });
      t += 120; // within the relaxed 200 ms window
    }
    for (const e of evs) slow.push(e);
    expect(slow.push({ key: "Enter", timeStampMs: t })).toMatchObject({ kind: "scan" });
  });
});
