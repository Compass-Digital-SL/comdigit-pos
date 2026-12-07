import { describe, expect, it } from "vitest";
import { chooseStrategy, isBarcodeDetectorSupported, isCameraSupported } from "./types.js";

describe("chooseStrategy", () => {
  it("prefers the native BarcodeDetector", () => {
    expect(chooseStrategy({ hasBarcodeDetector: true, hasCamera: true, hasWasm: true })).toBe(
      "native",
    );
  });

  it("falls back to wasm when there is no native detector", () => {
    expect(chooseStrategy({ hasBarcodeDetector: false, hasCamera: true, hasWasm: true })).toBe(
      "wasm",
    );
  });

  it("is unsupported with no camera, or no decoder at all", () => {
    expect(chooseStrategy({ hasBarcodeDetector: true, hasCamera: false, hasWasm: true })).toBe(
      "unsupported",
    );
    expect(chooseStrategy({ hasBarcodeDetector: false, hasCamera: true, hasWasm: false })).toBe(
      "unsupported",
    );
  });
});

describe("capability detection", () => {
  it("reports no native BarcodeDetector in jsdom", () => {
    expect(isBarcodeDetectorSupported()).toBe(false);
  });

  it("reflects whether getUserMedia is present", () => {
    expect(typeof isCameraSupported()).toBe("boolean");
  });
});
