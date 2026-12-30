/**
 * Serial / IMEI capture validation for a serial-tracked line (T22; sync C5).
 *
 * The format check is the shared core rule ({@link isValidSerialNumber}) so a
 * terminal and the server reject a malformed IMEI identically. On top of that the
 * terminal checks its **local** knowledge: a serial already marked sold in the
 * last sync, or one already captured elsewhere in this cart. It cannot be certain
 * a serial is unsold across all terminals offline — a true double-sale is resolved
 * as a serial conflict on sync (C5) — so a locally-sold serial is a hard block and
 * an unknown one is allowed through.
 */

import { isValidSerialNumber, type SerialType } from "@comdigit/core";

/** What the terminal knows about a serial from its last sync. */
export type SerialLocalStatus = "available" | "sold" | "unknown";

export type SerialCheck =
  | { readonly ok: true; readonly value: string }
  | {
      readonly ok: false;
      readonly reason: "invalid-format" | "already-sold" | "duplicate-in-cart";
    };

export interface SerialCheckContext {
  readonly type: SerialType;
  readonly localStatus: SerialLocalStatus;
  /** Serials already captured in the current cart (any line). */
  readonly inCart: ReadonlySet<string>;
}

/** Normalise a captured serial: trim, and upper-case an IMEI's digits are unchanged. */
export function normaliseSerial(value: string): string {
  return value.trim();
}

/** Validate one captured serial against format, local status and the cart. */
export function checkSerial(value: string, ctx: SerialCheckContext): SerialCheck {
  const v = normaliseSerial(value);
  if (!isValidSerialNumber(v, ctx.type)) return { ok: false, reason: "invalid-format" };
  if (ctx.inCart.has(v)) return { ok: false, reason: "duplicate-in-cart" };
  if (ctx.localStatus === "sold") return { ok: false, reason: "already-sold" };
  return { ok: true, value: v };
}

/** Are enough serials captured for the quantity on the line? One serial per whole unit. */
export function serialsComplete(captured: number, qtyUnits: number): boolean {
  return captured >= qtyUnits;
}
