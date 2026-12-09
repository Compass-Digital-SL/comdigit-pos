/**
 * Barcode generation and parsing (T13; ADR-0008 — this is a rule that must agree
 * offline and online, so it lives in `@comdigit/core`, pure and IO-free). The API
 * uses it to generate internal barcodes and to classify scanned codes; the POS
 * reuses the exact same logic offline so a scan resolves identically on every
 * device.
 *
 * R1 symbologies: EAN-13, EAN-8, UPC-A (numeric retail codes) and Code 128
 * (free-text, e.g. serials). GS1-128 / scale (price-embedded) barcodes are
 * reserved for R3 (see the task scope) and are parsed only as plain Code 128.
 */

/** A barcode symbology recognised in R1. */
export type Symbology = "ean13" | "ean8" | "upca" | "code128";

export interface ParsedBarcode {
  /** The classified symbology. */
  symbology: Symbology;
  /** The normalised value (trimmed; digits only for numeric symbologies). */
  value: string;
  /** For a numeric symbology: did the embedded check digit verify? */
  checkDigitValid: boolean;
  /**
   * True when this is one of our internally generated EAN-13 codes — a GS1
   * "restricted distribution" code whose first digit is `2`. These never clash
   * with a manufacturer's global number, so a shop may print them freely.
   */
  internal: boolean;
}

/** Internal EAN-13 prefixes are the GS1 restricted-distribution range (first digit 2). */
const INTERNAL_FIRST_DIGIT = "2";

const DIGITS_ONLY = /^[0-9]+$/;
/** Code 128 (code set B) covers printable ASCII 32–126. */
const CODE128_PRINTABLE = /^[\x20-\x7e]+$/;

/**
 * The EAN/UPC check digit over a run of payload digits. Weights alternate 3,1,…
 * applied **from the rightmost payload digit leftwards** (the GS1 rule), which
 * makes it correct for any payload length (EAN-13 → 12, UPC-A → 11, EAN-8 → 7).
 */
export function eanCheckDigit(payload: string): number {
  if (!DIGITS_ONLY.test(payload)) {
    throw new Error("eanCheckDigit: payload must be digits only");
  }
  let sum = 0;
  // i counts position from the right (0 = rightmost payload digit → weight 3).
  for (let i = 0; i < payload.length; i++) {
    const digit = payload.charCodeAt(payload.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** Validate a full numeric code (payload + trailing check digit) of a known length. */
function hasValidCheckDigit(full: string): boolean {
  const payload = full.slice(0, -1);
  const check = full.charCodeAt(full.length - 1) - 48;
  return eanCheckDigit(payload) === check;
}

export interface GenerateInternalOptions {
  /**
   * The tenant's internal prefix: three digits beginning with `2` (e.g. `200`,
   * `299`). Each tenant is assigned one so its codes never collide with another
   * tenant's on a shared report or a transfer.
   */
  prefix: string;
  /**
   * The per-tenant item sequence (a positive integer). It is zero-padded to fill
   * the 12-digit payload after the prefix, so it must fit in `12 - prefix.length`
   * digits (9 digits for a 3-digit prefix: up to 999,999,999 items).
   */
  sequence: number;
}

/**
 * Build one of our internal EAN-13 barcodes: `prefix` + zero-padded `sequence` +
 * computed check digit, 13 digits in all. The result always parses back as
 * `{ symbology: "ean13", internal: true, checkDigitValid: true }`.
 */
export function generateInternalBarcode(opts: GenerateInternalOptions): string {
  const { prefix, sequence } = opts;
  if (!/^2[0-9]{2}$/.test(prefix)) {
    throw new Error("generateInternalBarcode: prefix must be 3 digits starting with 2 (200–299)");
  }
  if (!Number.isInteger(sequence) || sequence < 0) {
    throw new Error("generateInternalBarcode: sequence must be a non-negative integer");
  }
  const bodyLen = 12 - prefix.length; // 9 for a 3-digit prefix
  const body = String(sequence);
  if (body.length > bodyLen) {
    throw new Error(`generateInternalBarcode: sequence exceeds ${bodyLen} digits`);
  }
  const payload = prefix + body.padStart(bodyLen, "0");
  return payload + String(eanCheckDigit(payload));
}

/**
 * Classify and validate a scanned or typed barcode. Numeric codes of length 13 /
 * 12 / 8 are EAN-13 / UPC-A / EAN-8 and carry a check digit; anything else that
 * is printable ASCII is treated as Code 128 (serials, custom labels). Whitespace
 * is trimmed first. Throws on empty / non-printable input.
 */
export function parseBarcode(raw: string): ParsedBarcode {
  const value = raw.trim();
  if (value === "") throw new Error("parseBarcode: empty barcode");

  if (DIGITS_ONLY.test(value)) {
    if (value.length === 13) {
      return {
        symbology: "ean13",
        value,
        checkDigitValid: hasValidCheckDigit(value),
        internal: value[0] === INTERNAL_FIRST_DIGIT,
      };
    }
    if (value.length === 12) {
      return {
        symbology: "upca",
        value,
        checkDigitValid: hasValidCheckDigit(value),
        internal: false,
      };
    }
    if (value.length === 8) {
      return {
        symbology: "ean8",
        value,
        checkDigitValid: hasValidCheckDigit(value),
        internal: false,
      };
    }
    // A numeric string of some other length: not a retail symbology we validate.
    return { symbology: "code128", value, checkDigitValid: false, internal: false };
  }

  if (!CODE128_PRINTABLE.test(value)) {
    throw new Error("parseBarcode: barcode contains non-printable characters");
  }
  return { symbology: "code128", value, checkDigitValid: false, internal: false };
}

/** Is this a well-formed EAN-13/EAN-8/UPC-A code with a correct check digit? */
export function isValidRetailBarcode(raw: string): boolean {
  try {
    const parsed = parseBarcode(raw);
    return parsed.symbology !== "code128" && parsed.checkDigitValid;
  } catch {
    return false;
  }
}
