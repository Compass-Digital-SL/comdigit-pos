/**
 * Selling-screen domain types (T22).
 *
 * These describe the *draft sale* the cashier builds on the terminal — the lines,
 * the attached customer, the order-level discount — before payment (T23). A line
 * carries a **price snapshot** taken when the item was added (sync-protocol C10:
 * the sale keeps the terminal's price even if the catalogue changes mid-offline),
 * plus the per-line facts the pricing core and the regulatory rules need: tax
 * class, MRP ceiling, captured serials, the FEFO batch draw and any Rx record.
 *
 * The draft is plain data; {@link ./cart-store} holds it behind an observable
 * store and {@link ./cart-store}.computeTotals prices it through `@comdigit/core`
 * `cartTotals` — the one engine the server re-runs on ingestion.
 */

import type { Discount } from "@comdigit/core";
import type { IndexUnit, IndexVariant } from "../scanner/product-index.js";

/** A captured unit identifier for a serial/IMEI-tracked line (one per unit sold). */
export interface SerialCapture {
  readonly value: string;
  readonly type: "serial" | "imei";
}

/** One batch draw for a batch-tracked line (FEFO result or a manual pick). */
export interface BatchDraw {
  readonly batchId: string;
  readonly qtyMilli: bigint;
  readonly expiry: string | null;
  /** The batch's own MRP override (minor units per base unit), if it differs. */
  readonly mrpOverrideMinor: number | null;
}

/** A prescription record attached to an Rx-only line (PH-6). */
export interface RxRecord {
  readonly prescriber: string;
  readonly patient: string;
  readonly reference: string;
  /** ISO calendar day of the prescription. */
  readonly date: string;
  /** Optional reference to a captured photo (stored by the native layer). */
  readonly photoRef?: string;
}

/** A granted manager override that authorised an otherwise-blocked line action. */
export interface OverrideGrant {
  /** What was overridden, e.g. `discount.line`, `price.override`. */
  readonly action: string;
  /** The manager (staff id) who authorised it. */
  readonly authorisedBy: string;
  /** When it was granted (ISO 8601). */
  readonly at: string;
}

/** The customer attached to a sale (F2): identity plus the offline credit facts (C8). */
export interface CustomerRef {
  readonly customerId: string;
  readonly name: string;
  readonly phone: string;
  /** Price level to resolve prices at (resolved upstream into the snapshot). */
  readonly priceLevelId?: string;
  /** Loyalty points balance last synced (for the earn preview). */
  readonly loyaltyBalance?: bigint;
  /** Available credit at the last sync, minor units (C8). */
  readonly availableCreditMinor?: number;
}

/** One line of the draft sale. */
export interface SaleLine {
  /** Local line id (UUID), stable for the life of the draft. */
  readonly lineId: string;
  readonly variantId: string;
  readonly productId: string | null;
  readonly categoryId: string | null;
  readonly name: string;
  /** The selling unit chosen for this line. */
  readonly unitId: string;
  readonly unitLabel: string;
  /** Base selling units per chosen unit, in milli (box of 12 → 12000). */
  readonly factorMilli: bigint;
  /** Price snapshot: the unit price at the moment the line was added (minor units). */
  readonly basePriceMinor: number;
  readonly taxClassId: string | null;
  /** Product MRP per one base unit, minor units (PH-2); null = no cap. */
  readonly mrpMinor: number | null;
  readonly rxOnly: boolean;
  readonly serialType: "none" | "serial" | "imei";
  readonly batchTracked: boolean;
  readonly sellByDecimal: boolean;
  /** Quantity in the chosen selling unit, as `qty_milli` (ADR-0008). */
  readonly qtyMilli: bigint;
  /** Manual price override (minor units) that replaces the snapshot, if set. */
  readonly priceOverrideMinor?: number;
  /** Line discount (percentage or amount), if set. */
  readonly lineDiscount?: Discount;
  readonly serials: readonly SerialCapture[];
  /** FEFO/manual batch draws for a batch-tracked line. */
  readonly batch: readonly BatchDraw[];
  readonly rx?: RxRecord;
  /** Overrides that authorised actions on this line (for the audit trail). */
  readonly overrides: readonly OverrideGrant[];
}

/** The whole draft sale. */
export interface SaleDraft {
  readonly currency: string;
  readonly lines: readonly SaleLine[];
  readonly orderDiscount?: Discount;
  readonly customer?: CustomerRef;
}

/** A sale parked for later (F6 hold/recall). */
export interface HeldSale {
  readonly id: string;
  readonly draft: SaleDraft;
  readonly heldAt: string;
  /** A short label (customer name, line count) for the recall list. */
  readonly label: string;
}

/** Build a sale line from a resolved index match at a given quantity. */
export function lineFromMatch(
  lineId: string,
  variant: IndexVariant,
  unit: IndexUnit,
  qtyMilli: bigint,
): SaleLine {
  return {
    lineId,
    variantId: variant.variantId,
    productId: variant.productId,
    categoryId: variant.categoryId,
    name: variant.name,
    unitId: unit.unitId,
    unitLabel: unit.unitLabel,
    factorMilli: unit.factorMilli,
    basePriceMinor: unit.unitPriceMinor,
    taxClassId: variant.taxClassId,
    mrpMinor: variant.mrpMinor,
    rxOnly: variant.rxOnly,
    serialType: variant.serialType,
    batchTracked: variant.batchTracked,
    sellByDecimal: variant.sellByDecimal,
    qtyMilli,
    serials: [],
    batch: [],
    overrides: [],
  };
}
