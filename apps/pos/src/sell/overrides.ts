/**
 * Manager-override gating and audit for line actions (T22; sync-protocol §5
 * `override.used`, security.md "sensitive actions write the audit log").
 *
 * Some selling actions are gated by a permission the cashier may lack: a price
 * override (`price.override`), a line/order discount above the operator's role
 * ceiling (T09), a line void (`sales.void_line`). When the operator lacks it, the
 * action may still proceed with a **manager override** — a manager authenticates,
 * the action is allowed once, and the fact is recorded both on the line (for the
 * receipt/back office) and as an `override.used` command in the outbox so the
 * server writes it to the audit log. This module is the pure decision + payload
 * builder; the PIN prompt and the outbox write are the screen's job.
 */

import {
  type Discount,
  type DiscountCeiling,
  type DiscountScope,
  discountRequiresOverride,
  type Money,
  type Rounding,
} from "@comdigit/core";
import type { OverrideGrant } from "./types.js";

/** The signed-in cashier: who they are, what they may do, their discount ceiling. */
export interface Operator {
  readonly staffId: string;
  readonly permissions: ReadonlySet<string>;
  readonly discountCeiling: DiscountCeiling;
}

/** Does the operator hold a permission outright? */
export function hasPermission(op: Operator, permission: string): boolean {
  return op.permissions.has(permission);
}

/**
 * Whether an action guarded by a single permission needs a manager override:
 * true exactly when the operator does not hold it. Used for `price.override`,
 * `sales.void_line`, `cash.no_sale`, etc.
 */
export function actionNeedsOverride(op: Operator, permission: string | undefined): boolean {
  if (permission === undefined) return false;
  return !op.permissions.has(permission);
}

/**
 * Whether a requested discount needs a manager override. The operator must hold
 * the base permission (`discount.line` / `discount.order`) *and* be within their
 * role ceiling; either failing requires an override.
 */
export function discountNeedsOverride(
  op: Operator,
  base: Money,
  discount: Discount,
  scope: DiscountScope,
  rounding: Rounding = "half-up",
): boolean {
  const permission = scope === "line" ? "discount.line" : "discount.order";
  if (!op.permissions.has(permission)) return true;
  return discountRequiresOverride(base, discount, scope, op.discountCeiling, rounding);
}

/** The payload of an `override.used` command (sync-protocol §5). */
export interface OverridePayload {
  /** The gated action, e.g. `price.override`, `discount.line`, `sales.void_line`. */
  readonly action: string;
  /** The cashier who requested it. */
  readonly operatorId: string;
  /** The manager who authorised it (verified by PIN at the terminal). */
  readonly authorisedBy: string;
  /** When it was authorised (ISO 8601). */
  readonly at: string;
  /** The line it applied to, if line-scoped. */
  readonly lineId?: string;
  /** Optional reason text and action-specific context (amounts, ppm) for the audit. */
  readonly reason?: string;
  readonly context?: Readonly<Record<string, number | string>>;
}

/** Build the `override.used` command payload for the outbox / audit log. */
export function buildOverridePayload(input: OverridePayload): OverridePayload {
  return input;
}

/** The on-line grant recorded against the sale line from an authorised override. */
export function grantFromPayload(payload: OverridePayload): OverrideGrant {
  return { action: payload.action, authorisedBy: payload.authorisedBy, at: payload.at };
}
