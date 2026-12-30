/**
 * Display formatting for the selling screen (T22). Money is formatted from integer
 * minor units and quantities from `qty_milli` — no float ever enters (CLAUDE.md
 * §3). These are presentation helpers only; all arithmetic stays in the core.
 */

import { formatQty, type Money, type Qty } from "@comdigit/core";
import { formatMinorUnits } from "@comdigit/ui";

/** Format money as `LKR 1,250.00`-style text (minor units → major, grouped). */
export function formatMoney(money: Money): string {
  return `${money.currency} ${group(formatMinorUnits(Number(money.minor), 2))}`;
}

/** Format a bare minor-unit integer in a currency. */
export function formatMinor(minor: number, currency: string): string {
  return `${currency} ${group(formatMinorUnits(minor, 2))}`;
}

/** Format a quantity, dropping trailing zeros for readability (2.750 → 2.75). */
export function formatQuantity(qty: Qty): string {
  return trimQty(formatQty(qty));
}

export function formatQtyMilli(milli: bigint): string {
  return trimQty(formatQty({ milli }));
}

/** Add thousands separators to the whole part of a "123456.78" string. */
function group(value: string): string {
  const neg = value.startsWith("-");
  const body = neg ? value.slice(1) : value;
  const [whole = "0", frac] = body.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${grouped}${frac !== undefined ? `.${frac}` : ""}`;
}

/** Drop superfluous trailing zeros from a `numeric(14,3)` string: 2.750 → 2.75, 3.000 → 3. */
function trimQty(value: string): string {
  if (!value.includes(".")) return value;
  const trimmed = value.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed === "" ? "0" : trimmed;
}
