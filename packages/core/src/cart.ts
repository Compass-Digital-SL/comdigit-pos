/**
 * `cartTotals` — the single pricing function the POS (offline) and the server
 * (on sale ingestion) both call, so a sale's totals are computed once and only
 * revalidated, never recomputed differently (ADR-0008, sync C10).
 *
 * ## Rounding order (fixed, documented)
 * Reconciles ADR-0008 (line → discount → tax → total → cash) with T14's scope:
 *   1. **Line amount** = unit price × quantity, rounded to minor units.
 *   2. **Line discount** applied to the line amount.
 *   3. **Order discount** allocated pro-rata across lines by their post-line-discount
 *      amount, with no cent lost ({@link allocateOrderDiscount}).
 *   4. **Tax** computed per line from the line's taxable base (inclusive or
 *      exclusive), once, at the rounded base.
 *   5. **Totals** summed; **cash rounding** applied to the grand total for a cash
 *      tender (configurable 1/5/10 LKR).
 * Amounts are in the price's own mode space: a net base in exclusive mode, a gross
 * base in inclusive mode; the per-line tax split reconciles the two.
 *
 * ## MRP cap (regulatory PH-2)
 * For a pharmacy line with an MRP, the **final per-unit gross price** (after all
 * discounts and tax) may not exceed the MRP. A violation is a **hard error**
 * ({@link MrpExceededError}) — there is no override, offline included.
 */

import { ceilingFor, type DiscountCeiling, type DiscountScope } from "./discount.js";
import {
  allocateOrderDiscount,
  type Discount,
  discountAmount,
  effectiveDiscountPpm,
} from "./discounts.js";
import { earnPoints, type LoyaltyProgramme } from "./loyalty.js";
import { type Currency, type Money, sum, zero } from "./money.js";
import { multiplyMoney, QTY_SCALE, type Qty } from "./qty.js";
import { type CashRoundingStep, type Rounding, roundCash, roundRatio } from "./rounding.js";
import {
  type PricingMode,
  resolveRate,
  splitTax,
  summariseTax,
  type TaxRate,
  type TaxSummaryRow,
} from "./tax.js";

/** Raised when a pharmacy line's final unit price would exceed its MRP (PH-2). */
export class MrpExceededError extends Error {
  readonly code = "mrp_exceeded";
  constructor(
    readonly lineIndex: number,
    readonly finalUnitPrice: Money,
    readonly mrp: Money,
    readonly lineId?: string,
  ) {
    super(
      `line ${lineId ?? lineIndex}: final unit price ${finalUnitPrice.minor} exceeds MRP ${mrp.minor}`,
    );
    this.name = "MrpExceededError";
  }
}

/** One line to price. */
export interface CartLineInput {
  readonly lineId?: string;
  readonly categoryId?: string | null;
  readonly productId?: string | null;
  /** The resolved selling-unit price (net in exclusive mode, gross in inclusive). */
  readonly unitPrice: Money;
  readonly qty: Qty;
  /** Tax class for rate resolution; omit for an untaxed line. */
  readonly taxClassId?: string | null;
  readonly lineDiscount?: Discount;
  /** Per-unit MRP (gross retail ceiling) for a pharmacy line; null/omitted = no cap. */
  readonly mrp?: Money | null;
  /** Whether the line earns loyalty points (default true). */
  readonly loyaltyEligible?: boolean;
}

/** The cart and the pricing context. */
export interface Cart {
  readonly currency: Currency;
  readonly lines: readonly CartLineInput[];
  readonly orderDiscount?: Discount;
}

export interface CartContext {
  readonly pricingMode: PricingMode;
  readonly taxRates: readonly TaxRate[];
  /** The moment to price at (epoch ms), for tax effective dates. */
  readonly at: number;
  /** Minor-unit rounding mode (default half-up). */
  readonly rounding?: Rounding;
  /** Apply cash rounding to the grand total at this step (a cash tender). */
  readonly cashRoundingStep?: CashRoundingStep;
  /** Operator's discount ceiling (T09); when set, over-ceiling discounts flag requires_override. */
  readonly discountCeiling?: DiscountCeiling;
  readonly loyaltyProgramme?: LoyaltyProgramme;
}

export interface CartLineTotal {
  readonly lineId?: string;
  readonly net: Money;
  readonly tax: Money;
  readonly gross: Money;
  readonly taxPpm: number;
  readonly lineDiscount: Money;
  readonly orderDiscountShare: Money;
  readonly requiresOverride: boolean;
}

export interface CartTotals {
  readonly lines: readonly CartLineTotal[];
  /** Σ line amount before any discount (price-mode space). */
  readonly subtotal: Money;
  readonly lineDiscountTotal: Money;
  readonly orderDiscountTotal: Money;
  /** Σ line net (value excluding tax). */
  readonly net: Money;
  readonly taxTotal: Money;
  readonly taxSummary: readonly TaxSummaryRow[];
  /** Grand total including tax, before cash rounding. */
  readonly total: Money;
  /** Cash-rounding adjustment (0 when no cash rounding). */
  readonly cashRounding: Money;
  /** Amount actually payable: total + cash rounding. */
  readonly payable: Money;
  readonly loyaltyPoints: bigint;
  readonly requiresOverride: boolean;
}

/** Indexed access with an invariant guard (parallel arrays are all cart-length). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`internal: missing element at ${i}`);
  return v;
}

function rateFor(ctx: CartContext, taxClassId: string | null | undefined): number {
  if (!taxClassId) return 0;
  return resolveRate(ctx.taxRates, taxClassId, ctx.at) ?? 0;
}

/**
 * Price a cart. Pure and deterministic; throws {@link MrpExceededError} for an
 * MRP violation. See the file header for the rounding order and the MRP rule.
 */
export function cartTotals(cart: Cart, ctx: CartContext): CartTotals {
  const rounding: Rounding = ctx.rounding ?? "half-up";
  const currency = cart.currency;

  // 1 + 2: line amount, then line discount, in price-mode space.
  const lineAmounts: Money[] = [];
  const lineDiscounts: Money[] = [];
  const afterLineDiscount: Money[] = [];
  for (const line of cart.lines) {
    if (line.unitPrice.currency !== currency) throw new TypeError("line currency mismatch");
    const amount = multiplyMoney(line.unitPrice, line.qty, rounding);
    const disc = line.lineDiscount
      ? discountAmount(amount, line.lineDiscount, rounding)
      : zero(currency);
    lineAmounts.push(amount);
    lineDiscounts.push(disc);
    afterLineDiscount.push({ minor: amount.minor - disc.minor, currency });
  }

  // 3: allocate the order discount across lines by post-line-discount amount.
  const orderDiscountTotal = cart.orderDiscount
    ? discountAmount(sum(afterLineDiscount, currency), cart.orderDiscount, rounding)
    : zero(currency);
  const orderShares = cart.orderDiscount
    ? allocateOrderDiscount(orderDiscountTotal, afterLineDiscount)
    : afterLineDiscount.map(() => zero(currency));

  // 4 + MRP: tax per line, then the MRP cap on the final unit gross.
  const lines: CartLineTotal[] = [];
  const summaryInput: { ppm: number; split: ReturnType<typeof splitTax> }[] = [];
  for (const [i, line] of cart.lines.entries()) {
    const afterLine = at(afterLineDiscount, i);
    const share = at(orderShares, i);
    const taxable: Money = { minor: afterLine.minor - share.minor, currency };
    const ppm = rateFor(ctx, line.taxClassId);
    const split = splitTax(taxable, ppm, ctx.pricingMode, rounding);
    summaryInput.push({ ppm, split });

    if (line.mrp && line.mrp.minor >= 0n && line.qty.milli > 0n) {
      const unitGross = roundRatio(split.gross.minor * QTY_SCALE, line.qty.milli, rounding);
      if (unitGross > line.mrp.minor) {
        throw new MrpExceededError(i, { minor: unitGross, currency }, line.mrp, line.lineId);
      }
    }

    const requiresOverride =
      ctx.discountCeiling !== undefined &&
      overCeiling(at(lineAmounts, i), line.lineDiscount, "line", ctx.discountCeiling, rounding);

    lines.push({
      ...(line.lineId !== undefined ? { lineId: line.lineId } : {}),
      net: split.net,
      tax: split.tax,
      gross: split.gross,
      taxPpm: ppm,
      lineDiscount: at(lineDiscounts, i),
      orderDiscountShare: share,
      requiresOverride,
    });
  }

  // 5: totals and cash rounding.
  const subtotal = sum(lineAmounts, currency);
  const lineDiscountTotal = sum(lineDiscounts, currency);
  const net = sum(
    lines.map((l) => l.net),
    currency,
  );
  const taxTotal = sum(
    lines.map((l) => l.tax),
    currency,
  );
  const total = sum(
    lines.map((l) => l.gross),
    currency,
  );

  const step: CashRoundingStep = ctx.cashRoundingStep ?? 1;
  const payableMinor = roundCash(total.minor, step);
  const cashRounding: Money = { minor: payableMinor - total.minor, currency };
  const payable: Money = { minor: payableMinor, currency };

  // Order discount override check.
  const orderOverride =
    ctx.discountCeiling !== undefined && cart.orderDiscount !== undefined
      ? overCeiling(
          sum(afterLineDiscount, currency),
          cart.orderDiscount,
          "order",
          ctx.discountCeiling,
          rounding,
        )
      : false;
  const requiresOverride = orderOverride || lines.some((l) => l.requiresOverride);

  let loyaltyPoints = 0n;
  if (ctx.loyaltyProgramme) {
    const earnLines = cart.lines
      .map((line, i) => ({
        amount: at(lines, i).net,
        categoryId: line.categoryId ?? null,
        productId: line.productId ?? null,
        eligible: line.loyaltyEligible !== false,
      }))
      .filter((l) => l.eligible);
    loyaltyPoints = earnPoints(earnLines, ctx.loyaltyProgramme);
  }

  return {
    lines,
    subtotal,
    lineDiscountTotal,
    orderDiscountTotal,
    net,
    taxTotal,
    taxSummary: summariseTax(summaryInput, currency),
    total,
    cashRounding,
    payable,
    loyaltyPoints,
    requiresOverride,
  };
}

function overCeiling(
  base: Money,
  discount: Discount | undefined,
  scope: DiscountScope,
  limits: DiscountCeiling,
  rounding: Rounding,
): boolean {
  if (!discount) return false;
  return effectiveDiscountPpm(base, discount, rounding) > ceilingFor(limits, scope);
}
