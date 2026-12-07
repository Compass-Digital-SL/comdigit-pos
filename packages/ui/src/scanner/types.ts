/** A decoded barcode. */
export interface BarcodeResult {
  rawValue: string;
  format: string;
}

/** Decode strategy chosen at runtime. */
export type DecodeStrategy = "native" | "wasm" | "unsupported";

/** Minimal shape of the platform `BarcodeDetector` we rely on. */
export interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string; format: string }[]>;
}
export interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: BarcodeDetectorCtor;
  }
}

/**
 * Pick a decode strategy from the runtime's capabilities. Native
 * `BarcodeDetector` (Android Chrome) is preferred; otherwise the ZXing-WASM
 * fallback (iOS Safari, which lacks `BarcodeDetector`). `unsupported` only when
 * there is no camera at all.
 */
export function chooseStrategy(caps: {
  hasBarcodeDetector: boolean;
  hasCamera: boolean;
  hasWasm: boolean;
}): DecodeStrategy {
  if (!caps.hasCamera) return "unsupported";
  if (caps.hasBarcodeDetector) return "native";
  if (caps.hasWasm) return "wasm";
  return "unsupported";
}

/** Whether the native `BarcodeDetector` is available in this environment. */
export function isBarcodeDetectorSupported(): boolean {
  return typeof window !== "undefined" && typeof window.BarcodeDetector === "function";
}

/** Whether a camera can be requested in this environment. */
export function isCameraSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices !== "undefined" &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}
