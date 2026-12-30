/**
 * Cart engine and observable store for the selling screen (T22).
 *
 * The *pricing* is not done here — it is delegated to `@comdigit/core`
 * {@link cartTotals}, the single engine the server re-runs on sale ingestion
 * (ADR-0008), so the terminal and the server always agree. This module owns the
 * **draft state**: the pure reducers that add/alter/remove lines and the thin
 * observable {@link SellStore} the React screen subscribes to. No IO, no DOM, so
 * the whole cart is unit-testable without a browser.
 *
 * Line → core mapping notes:
 *   - the unit price passed to the core is the manual override if set, else the
 *     line's price snapshot (sync-protocol C10);
 *   - the MRP ceiling (PH-2) is the batch override if any (the strictest), else
 *     the product MRP, scaled from a base unit to the line's selling unit by its
 *     pack factor, so a box of 12 is capped at 12× the unit MRP.
 */

import {
  type Cart,
  type CartContext,
  type CartLineInput,
  type CartTotals,
  cartTotals,
  type Discount,
  effectiveMrpMinor,
  money,
  type Rounding,
  roundRatio,
} from "@comdigit/core";
import type { IndexUnit, IndexVariant } from "../scanner/product-index.js";
import {
  type BatchDraw,
  type CustomerRef,
  lineFromMatch,
  type OverrideGrant,
  type RxRecord,
  type SaleDraft,
  type SaleLine,
  type SerialCapture,
} from "./types.js";

/** The pricing context for a terminal: tax rates, mode, rounding, ceilings. */
export type SellPricingContext = CartContext;

/** The effective per-unit MRP ceiling of a line, scaled to its selling unit, or null. */
export function lineMrpMinor(line: SaleLine, rounding: Rounding = "half-up"): bigint | null {
  const batchOverride = strictestBatchMrp(line.batch);
  const base = effectiveMrpMinor(
    line.mrpMinor !== null ? BigInt(line.mrpMinor) : null,
    batchOverride,
  );
  if (base === null) return null;
  // Scale a per-base-unit MRP to the line's selling unit by its pack factor.
  return roundRatio(base * line.factorMilli, 1000n, rounding);
}

/** The lowest (strictest) batch MRP override across a line's draws, or null. */
function strictestBatchMrp(batch: readonly BatchDraw[]): bigint | null {
  let lowest: bigint | null = null;
  for (const draw of batch) {
    if (draw.mrpOverrideMinor === null) continue;
    const v = BigInt(draw.mrpOverrideMinor);
    if (lowest === null || v < lowest) lowest = v;
  }
  return lowest;
}

/** Map a draft line to the core's {@link CartLineInput}. */
export function toCartLine(line: SaleLine, currency: string): CartLineInput {
  const unitMinor = line.priceOverrideMinor ?? line.basePriceMinor;
  const mrp = lineMrpMinor(line);
  return {
    lineId: line.lineId,
    productId: line.productId,
    categoryId: line.categoryId,
    unitPrice: money(unitMinor, currency),
    qty: { milli: line.qtyMilli },
    taxClassId: line.taxClassId,
    ...(line.lineDiscount ? { lineDiscount: line.lineDiscount } : {}),
    ...(mrp !== null ? { mrp: money(mrp, currency) } : {}),
  };
}

/** Price the whole draft through the core engine. Throws `MrpExceededError` on a cap breach. */
export function computeTotals(draft: SaleDraft, ctx: SellPricingContext): CartTotals {
  const cart: Cart = {
    currency: draft.currency,
    lines: draft.lines.map((l) => toCartLine(l, draft.currency)),
    ...(draft.orderDiscount ? { orderDiscount: draft.orderDiscount } : {}),
  };
  return cartTotals(cart, ctx);
}

// ---------------------------------------------------------------------------
// Pure reducers over SaleDraft
// ---------------------------------------------------------------------------

export function emptyDraft(currency = "LKR"): SaleDraft {
  return { currency, lines: [] };
}

/** Can a freshly scanned line fold into an existing one (same item, no per-unit capture)? */
export function isMergeable(line: SaleLine): boolean {
  return (
    line.serialType === "none" &&
    !line.batchTracked &&
    !line.rxOnly &&
    line.priceOverrideMinor === undefined &&
    line.lineDiscount === undefined
  );
}

function mapLine(draft: SaleDraft, lineId: string, fn: (l: SaleLine) => SaleLine): SaleDraft {
  return { ...draft, lines: draft.lines.map((l) => (l.lineId === lineId ? fn(l) : l)) };
}

export function addLine(draft: SaleDraft, line: SaleLine): SaleDraft {
  // Fold a plain scan of an item already on a plain line into that line's quantity.
  if (isMergeable(line)) {
    const existing = draft.lines.find(
      (l) => l.variantId === line.variantId && l.unitId === line.unitId && isMergeable(l),
    );
    if (existing) {
      return mapLine(draft, existing.lineId, (l) => ({
        ...l,
        qtyMilli: l.qtyMilli + line.qtyMilli,
      }));
    }
  }
  return { ...draft, lines: [...draft.lines, line] };
}

export function removeLine(draft: SaleDraft, lineId: string): SaleDraft {
  return { ...draft, lines: draft.lines.filter((l) => l.lineId !== lineId) };
}

export function setQty(draft: SaleDraft, lineId: string, qtyMilli: bigint): SaleDraft {
  if (qtyMilli <= 0n) throw new RangeError("quantity must be > 0");
  return mapLine(draft, lineId, (l) => ({ ...l, qtyMilli }));
}

/** Switch a line to another selling unit, taking a fresh price snapshot from it. */
export function setLineUnit(draft: SaleDraft, lineId: string, unit: IndexUnit): SaleDraft {
  return mapLine(draft, lineId, (l) => ({
    ...l,
    unitId: unit.unitId,
    unitLabel: unit.unitLabel,
    factorMilli: unit.factorMilli,
    basePriceMinor: unit.unitPriceMinor,
  }));
}

export function setPriceOverride(
  draft: SaleDraft,
  lineId: string,
  minor: number | undefined,
): SaleDraft {
  return mapLine(draft, lineId, (l) => {
    const next = { ...l };
    if (minor === undefined) delete (next as { priceOverrideMinor?: number }).priceOverrideMinor;
    else (next as { priceOverrideMinor?: number }).priceOverrideMinor = minor;
    return next;
  });
}

export function setLineDiscount(
  draft: SaleDraft,
  lineId: string,
  discount: Discount | undefined,
): SaleDraft {
  return mapLine(draft, lineId, (l) => {
    const next = { ...l };
    if (discount === undefined) delete (next as { lineDiscount?: Discount }).lineDiscount;
    else (next as { lineDiscount?: Discount }).lineDiscount = discount;
    return next;
  });
}

export function setOrderDiscount(draft: SaleDraft, discount: Discount | undefined): SaleDraft {
  const next = { ...draft };
  if (discount === undefined) delete (next as { orderDiscount?: Discount }).orderDiscount;
  else (next as { orderDiscount?: Discount }).orderDiscount = discount;
  return next;
}

export function attachCustomer(draft: SaleDraft, customer: CustomerRef | undefined): SaleDraft {
  const next = { ...draft };
  if (customer === undefined) delete (next as { customer?: CustomerRef }).customer;
  else (next as { customer?: CustomerRef }).customer = customer;
  return next;
}

export function setSerials(
  draft: SaleDraft,
  lineId: string,
  serials: readonly SerialCapture[],
): SaleDraft {
  return mapLine(draft, lineId, (l) => ({ ...l, serials }));
}

export function setBatch(draft: SaleDraft, lineId: string, batch: readonly BatchDraw[]): SaleDraft {
  return mapLine(draft, lineId, (l) => ({ ...l, batch }));
}

export function setRx(draft: SaleDraft, lineId: string, rx: RxRecord | undefined): SaleDraft {
  return mapLine(draft, lineId, (l) => {
    const next = { ...l };
    if (rx === undefined) delete (next as { rx?: RxRecord }).rx;
    else (next as { rx?: RxRecord }).rx = rx;
    return next;
  });
}

export function addOverride(draft: SaleDraft, lineId: string, grant: OverrideGrant): SaleDraft {
  return mapLine(draft, lineId, (l) => ({ ...l, overrides: [...l.overrides, grant] }));
}

// ---------------------------------------------------------------------------
// Observable store (UI-facing)
// ---------------------------------------------------------------------------

export interface SellState {
  readonly draft: SaleDraft;
  /** The highlighted line (keyboard navigation / line actions), or null. */
  readonly selectedLineId: string | null;
}

export interface SellStoreOptions {
  readonly currency?: string;
  /** Local line-id factory (injected for deterministic tests). */
  readonly newId?: () => string;
}

/**
 * A minimal observable store: holds the draft and the selection, applies the pure
 * reducers and notifies subscribers. React subscribes via `useSyncExternalStore`.
 */
export class SellStore {
  private state: SellState;
  private readonly listeners = new Set<() => void>();
  private readonly newId: () => string;

  constructor(options: SellStoreOptions = {}) {
    this.state = { draft: emptyDraft(options.currency ?? "LKR"), selectedLineId: null };
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  getState(): SellState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(next: SellState): void {
    this.state = next;
    for (const l of this.listeners) l();
  }

  private update(fn: (s: SellState) => SellState): void {
    this.set(fn(this.state));
  }

  /** Add a scanned/chosen item; returns the id of the line it landed on. */
  addItem(variant: IndexVariant, unit: IndexUnit, qtyMilli: bigint): string {
    const line = lineFromMatch(this.newId(), variant, unit, qtyMilli);
    let landedOn = line.lineId;
    this.update((s) => {
      const before = s.draft.lines;
      const draft = addLine(s.draft, line);
      // If it merged, the new line id won't be present; select the merged line.
      if (draft.lines.length === before.length) {
        const merged = draft.lines.find(
          (l) => l.variantId === line.variantId && l.unitId === line.unitId,
        );
        if (merged) landedOn = merged.lineId;
      }
      return { draft, selectedLineId: landedOn };
    });
    return landedOn;
  }

  select(lineId: string | null): void {
    this.update((s) => ({ ...s, selectedLineId: lineId }));
  }

  /** Move the selection up/down the cart (arrow keys). */
  move(delta: 1 | -1): void {
    this.update((s) => {
      const lines = s.draft.lines;
      if (lines.length === 0) return { ...s, selectedLineId: null };
      const idx = lines.findIndex((l) => l.lineId === s.selectedLineId);
      const nextIdx =
        idx < 0 ? (delta > 0 ? 0 : lines.length - 1) : clamp(idx + delta, 0, lines.length - 1);
      return { ...s, selectedLineId: lines[nextIdx]?.lineId ?? null };
    });
  }

  /** Apply a pure reducer to the draft, preserving selection where still valid. */
  apply(fn: (draft: SaleDraft) => SaleDraft): void {
    this.update((s) => {
      const draft = fn(s.draft);
      const stillThere = draft.lines.some((l) => l.lineId === s.selectedLineId);
      return {
        draft,
        selectedLineId: stillThere ? s.selectedLineId : (draft.lines.at(-1)?.lineId ?? null),
      };
    });
  }

  /** Replace the whole draft (recall a held sale) and select its last line. */
  replaceDraft(draft: SaleDraft): void {
    this.set({ draft, selectedLineId: draft.lines.at(-1)?.lineId ?? null });
  }

  /** Clear to an empty draft in the same currency. */
  clear(): void {
    this.set({ draft: emptyDraft(this.state.draft.currency), selectedLineId: null });
  }

  /** The currently selected line, or null. */
  selectedLine(): SaleLine | null {
    return this.state.draft.lines.find((l) => l.lineId === this.state.selectedLineId) ?? null;
  }

  mintId(): string {
    return this.newId();
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi);
}
