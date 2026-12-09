/**
 * Price resolution (T14). Given a set of price entries and a selling context,
 * pick the one unit price that applies. A price is scoped by any combination of
 * price level, location, selling unit and customer level, and is bounded by
 * effective dates. More specific entries win; among equally specific entries the
 * one with the latest `effectiveFrom` wins (a later override of the same scope).
 *
 * Pure and deterministic, so the POS (from its synced price snapshot) and the
 * server resolve the same price (ADR-0008, sync C10).
 */

import type { Money } from "./money.js";
import { QTY_SCALE } from "./qty.js";
import { type Rounding, roundRatio } from "./rounding.js";

/** A stored price. A `null` dimension means "applies to any value of it". */
export interface PriceEntry {
  readonly variantId: string;
  readonly priceLevelId: string | null;
  readonly locationId: string | null;
  readonly unitId: string | null;
  readonly customerLevelId: string | null;
  /** Inclusive lower bound (epoch ms). */
  readonly effectiveFrom: number;
  /** Exclusive upper bound (epoch ms), or null for open-ended. */
  readonly effectiveTo: number | null;
  readonly unitPrice: Money;
}

/** The context a price is resolved against. */
export interface PriceContext {
  readonly variantId: string;
  readonly priceLevelId?: string | null;
  readonly locationId?: string | null;
  readonly unitId?: string | null;
  readonly customerLevelId?: string | null;
  /** The moment to resolve at (epoch ms). */
  readonly at: number;
}

// Specificity weights: a matched specific dimension outranks any combination of
// lower-weighted ones, so e.g. a customer-level price always beats a price-level
// price. Powers of two over the four dimensions give a strict ordering.
const W_CUSTOMER = 8;
const W_PRICE_LEVEL = 4;
const W_LOCATION = 2;
const W_UNIT = 1;

function matchDim(entry: string | null, ctx: string | null | undefined): boolean {
  // A null entry dimension matches anything; a set entry must equal the context.
  if (entry === null) return true;
  return entry === (ctx ?? null);
}

function isEffective(entry: PriceEntry, at: number): boolean {
  if (at < entry.effectiveFrom) return false;
  if (entry.effectiveTo !== null && at >= entry.effectiveTo) return false;
  return true;
}

function specificity(entry: PriceEntry): number {
  return (
    (entry.customerLevelId !== null ? W_CUSTOMER : 0) +
    (entry.priceLevelId !== null ? W_PRICE_LEVEL : 0) +
    (entry.locationId !== null ? W_LOCATION : 0) +
    (entry.unitId !== null ? W_UNIT : 0)
  );
}

function applies(entry: PriceEntry, ctx: PriceContext): boolean {
  return (
    entry.variantId === ctx.variantId &&
    isEffective(entry, ctx.at) &&
    matchDim(entry.priceLevelId, ctx.priceLevelId) &&
    matchDim(entry.locationId, ctx.locationId) &&
    matchDim(entry.unitId, ctx.unitId) &&
    matchDim(entry.customerLevelId, ctx.customerLevelId)
  );
}

/**
 * Resolve the applicable unit price, or `null` when nothing matches. Does not do
 * unit conversion — see {@link resolveUnitPrice} for that.
 */
export function resolvePrice(entries: readonly PriceEntry[], ctx: PriceContext): Money | null {
  let best: PriceEntry | null = null;
  let bestScore = -1;
  for (const e of entries) {
    if (!applies(e, ctx)) continue;
    const score = specificity(e);
    if (
      score > bestScore ||
      (score === bestScore && best !== null && e.effectiveFrom > best.effectiveFrom)
    ) {
      best = e;
      bestScore = score;
    }
  }
  return best?.unitPrice ?? null;
}

/**
 * Convert a price expressed per base unit into a price per selling unit, given
 * the conversion `1 sellingUnit = factorMilli/1000 baseUnit`. A pack of 12 (a
 * selling unit worth 12 base units) costs `baseUnitPrice × 12`.
 */
export function convertUnitPrice(
  baseUnitPrice: Money,
  factorMilli: bigint,
  rounding: Rounding,
): Money {
  if (factorMilli <= 0n) throw new RangeError("conversion factor must be positive");
  return {
    minor: roundRatio(baseUnitPrice.minor * factorMilli, QTY_SCALE, rounding),
    currency: baseUnitPrice.currency,
  };
}

/**
 * Resolve the price for `ctx.unitId`, falling back to the base unit price
 * converted by `conversion` when no direct price exists for the selling unit.
 * `baseUnitId`/`conversion` are optional; without them this is just
 * {@link resolvePrice}.
 */
export function resolveUnitPrice(
  entries: readonly PriceEntry[],
  ctx: PriceContext,
  conversion?: { baseUnitId: string; factorMilli: bigint },
  rounding: Rounding = "half-up",
): Money | null {
  const direct = resolvePrice(entries, ctx);
  if (direct !== null) return direct;
  if (!conversion || ctx.unitId == null || ctx.unitId === conversion.baseUnitId) return null;
  const base = resolvePrice(entries, { ...ctx, unitId: conversion.baseUnitId });
  if (base === null) return null;
  return convertUnitPrice(base, conversion.factorMilli, rounding);
}
