/**
 * HID (keyboard-wedge) barcode-scanner detection (T22).
 *
 * A 1D USB barcode scanner in keyboard-wedge mode "types" the decoded barcode as
 * a burst of keystrokes far faster than a human can, and ends it with a fixed
 * suffix (usually `Enter`). The selling screen must tell a scan apart from manual
 * typing **purely from the keystroke stream**, so it works no matter which field
 * (or none) has focus: the detector watches a global `keydown` stream and, when a
 * fast enough burst is terminated by a suffix, emits the decoded code.
 *
 * This module is the pure classifier — no DOM, no timers, no IO — so it is fully
 * unit-testable by feeding it `{ key, timeStampMs }` events. {@link useHidScanner}
 * (the React hook) binds it to `window` and routes the result. The heuristic is:
 *
 *   - characters arriving within `maxInterKeyMs` of each other form one *burst*;
 *     a slower gap starts a new burst (so human typing never accumulates);
 *   - a terminator (`Enter` by default) that arrives within `maxInterKeyMs` of a
 *     burst of at least `minScanLength` characters is a **scan**;
 *   - anything else — a slow terminator, a short burst, a control key mid-burst —
 *     is manual input, reported so the host can act on the focused field instead.
 *
 * Thresholds are options so a tenant can tune them for an unusually slow scanner
 * or a very fast typist (surfaced through device settings later).
 */

/** One keystroke, reduced to what classification needs. */
export interface HidKeyEvent {
  /** `KeyboardEvent.key`. A single printable character, or a named key. */
  readonly key: string;
  /** A monotonic timestamp in milliseconds (`event.timeStamp` / `performance.now()`). */
  readonly timeStampMs: number;
}

export interface HidScannerOptions {
  /** Longest gap (ms) between two keystrokes still counted as one scan burst. */
  readonly maxInterKeyMs?: number;
  /** Shortest burst length that may be treated as a scan (guards stray fast keys). */
  readonly minScanLength?: number;
  /** Keys that terminate a scan burst (the scanner's configured suffix). */
  readonly terminators?: readonly string[];
}

export const DEFAULT_MAX_INTER_KEY_MS = 35;
export const DEFAULT_MIN_SCAN_LENGTH = 3;
export const DEFAULT_TERMINATORS: readonly string[] = ["Enter", "Tab"];

/**
 * The classification of one keystroke:
 *   - `scan`      — a terminator closed a qualifying burst; `code` is the barcode.
 *   - `terminator`— a terminator that did **not** close a scan (manual Enter/Tab);
 *                   the host confirms the focused field / highlighted result.
 *   - `char`      — a printable character accepted into the current burst.
 *   - `other`     — any other key (Backspace, Arrow, F-key, a modifier chord);
 *                   it breaks the burst so a later terminator can't misfire.
 */
export type HidResult =
  | { readonly kind: "scan"; readonly code: string; readonly terminator: string }
  | { readonly kind: "terminator"; readonly key: string }
  | { readonly kind: "char"; readonly char: string }
  | { readonly kind: "other"; readonly key: string };

/**
 * Stateful keystroke classifier. Create one per terminal (or per hook mount) and
 * feed it every `keydown`; it holds only the in-flight burst, never any DOM.
 */
export class HidScannerDetector {
  private readonly maxInterKeyMs: number;
  private readonly minScanLength: number;
  private readonly terminators: ReadonlySet<string>;

  /** Characters of the current burst. */
  private buffer = "";
  /** Timestamp of the last accepted character, or null when the burst is empty. */
  private lastCharAt: number | null = null;
  /** Cleared to false if any inter-key gap in the burst exceeded the threshold. */
  private burstFast = true;

  constructor(options: HidScannerOptions = {}) {
    this.maxInterKeyMs = options.maxInterKeyMs ?? DEFAULT_MAX_INTER_KEY_MS;
    this.minScanLength = options.minScanLength ?? DEFAULT_MIN_SCAN_LENGTH;
    this.terminators = new Set(options.terminators ?? DEFAULT_TERMINATORS);
    if (this.maxInterKeyMs < 0) throw new RangeError("maxInterKeyMs must be ≥ 0");
    if (this.minScanLength < 1) throw new RangeError("minScanLength must be ≥ 1");
  }

  /** Classify one keystroke, advancing the burst state. */
  push(event: HidKeyEvent): HidResult {
    const { key, timeStampMs } = event;

    if (this.terminators.has(key)) {
      const code = this.buffer;
      const fastEnough =
        this.burstFast &&
        code.length >= this.minScanLength &&
        this.lastCharAt !== null &&
        timeStampMs - this.lastCharAt <= this.maxInterKeyMs;
      this.reset();
      return fastEnough ? { kind: "scan", code, terminator: key } : { kind: "terminator", key };
    }

    // A single printable character continues (or starts) a burst.
    if (key.length === 1) {
      if (this.lastCharAt === null) {
        // First character of a new burst.
        this.burstFast = true;
      } else if (timeStampMs - this.lastCharAt > this.maxInterKeyMs) {
        // Too slow to be part of the same scan: start a fresh burst at this char.
        this.buffer = "";
        this.burstFast = true;
      }
      this.buffer += key;
      this.lastCharAt = timeStampMs;
      return { kind: "char", char: key };
    }

    // Any other key (control, navigation, modifier chord) is a human action that
    // breaks a scan burst so a following terminator cannot be misread as a scan.
    this.reset();
    return { kind: "other", key };
  }

  /** Discard the in-flight burst (e.g. when a dialog closes). */
  reset(): void {
    this.buffer = "";
    this.lastCharAt = null;
    this.burstFast = true;
  }

  /** The characters buffered so far in the current burst (for diagnostics/tests). */
  get pending(): string {
    return this.buffer;
  }
}
