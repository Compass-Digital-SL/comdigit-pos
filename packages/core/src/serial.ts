/**
 * Serial / IMEI validation and lifecycle rules (T17). A serialised product
 * (phones, appliances) tracks each physical unit by a serial number; an IMEI is
 * the specific 15-digit identifier a mobile device carries, with a Luhn check
 * digit. These pure rules (ADR-0008) run on the server when a serial is captured
 * and are reused offline by the POS so an invalid IMEI is rejected without a
 * network round-trip.
 */

/** The kind of identifier a serial row holds. */
export type SerialType = "serial" | "imei";

/**
 * The serial lifecycle states (ADR-0007 C5). A unit is `in_stock` when received,
 * `sold` when it leaves on a sale, `returned` when a customer brings it back,
 * `in_transit` during a transfer, `rma` when sent for warranty repair, and
 * `written_off` when scrapped.
 */
export type SerialStatus = "in_stock" | "sold" | "returned" | "in_transit" | "rma" | "written_off";

export const SERIAL_STATUSES: readonly SerialStatus[] = [
  "in_stock",
  "sold",
  "returned",
  "in_transit",
  "rma",
  "written_off",
];

/**
 * The Luhn checksum (mod-10) used by IMEIs and payment card numbers. Returns
 * true when the digit string's check digit is consistent. Rejects anything that
 * is not all digits.
 */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** An IMEI is exactly 15 digits with a valid Luhn check digit. */
export function isValidImei(imei: string): boolean {
  return /^\d{15}$/.test(imei) && luhnValid(imei);
}

export type SerialValidation = { ok: true } | { ok: false; reason: "empty" | "imei-format" };

/**
 * Validate a serial for storage. An IMEI must pass {@link isValidImei}; a plain
 * serial need only be non-empty (manufacturers use many formats). The caller
 * enforces per-tenant uniqueness in the database.
 */
export function validateSerial(type: SerialType, value: string): SerialValidation {
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty" };
  if (type === "imei" && !isValidImei(trimmed)) return { ok: false, reason: "imei-format" };
  return { ok: true };
}

/**
 * Whether a serial in `status` may be sold. Only an in-stock or returned unit is
 * sellable; a unit already `sold` cannot be sold again (ADR-0007 C5 — the online
 * guard; an offline double-sale is caught at sync and queued as a conflict).
 */
export function canSellSerial(status: SerialStatus): boolean {
  return status === "in_stock" || status === "returned";
}
