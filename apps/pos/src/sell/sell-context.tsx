/**
 * Selling-screen data seam (T22).
 *
 * The screen needs catalogue, pricing, operator, and a few lookups that the rest
 * of the terminal owns (customer search, batch levels, serial status, manager
 * authentication, the outbox for `override.used`). Those are injected through this
 * context so the screen is decoupled from sync/storage wiring and is rendered in
 * tests with fakes. The app provides a real implementation in `main.tsx`; the
 * default is a safe empty one so the shell renders before sync has populated
 * anything.
 */

import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import { ProductIndex } from "../scanner/product-index.js";
import type { AvailableBatch } from "./batch-pick.js";
import type { SellPricingContext } from "./cart-store.js";
import type { Operator, OverridePayload } from "./overrides.js";
import type { SerialLocalStatus } from "./serial.js";
import type { CustomerRef } from "./types.js";

/** A manager authenticated for a one-shot override. */
export interface ManagerAuth {
  readonly staffId: string;
  readonly permissions: ReadonlySet<string>;
}

export interface SellData {
  /** In-memory product/barcode index, built from the snapshot and kept current by pull. */
  readonly index: ProductIndex;
  readonly currency: string;
  /** Pricing context (tax rates, mode, rounding, cash-rounding, loyalty, ceilings). */
  readonly pricing: SellPricingContext;
  /** The signed-in cashier. */
  readonly operator: Operator;
  /** Business date for FEFO/expiry (ISO calendar day, tenant tz). */
  readonly asOf: string;
  /** Block expired batches (pharmacy / tenant setting). */
  readonly blockExpired: boolean;
  /** Current time (ISO 8601); injected for deterministic tests. */
  now(): string;
  /** Search customers by phone (C8). */
  searchCustomers(query: string): Promise<readonly CustomerRef[]>;
  /** Quick-add a customer (C7 merge handled server-side on sync). */
  quickAddCustomer(input: { name: string; phone: string }): Promise<CustomerRef>;
  /** Available batches for a variant at this terminal's location. */
  loadBatches(variantId: string): Promise<readonly AvailableBatch[]>;
  /** Local knowledge of a serial from the last sync (available/sold/unknown). */
  serialStatus(variantId: string, value: string): SerialLocalStatus;
  /** Verify a manager PIN for an override; null when it is not a manager. */
  verifyManagerPin(pin: string): Promise<ManagerAuth | null>;
  /** Enqueue an `override.used` command (outbox) and write the audit log. */
  recordOverride(payload: OverridePayload): void;
}

/** Build a safe, empty default (no catalogue, permissive cashier, no manager). */
export function createDefaultSellData(over: Partial<SellData> = {}): SellData {
  const operator: Operator = over.operator ?? {
    staffId: "unknown",
    permissions: new Set([
      "price.override",
      "discount.line",
      "discount.order",
      "sales.void_line",
      "pharmacy.dispense_rx",
    ]),
    discountCeiling: { maxLinePpm: 1_000_000, maxOrderPpm: 1_000_000 },
  };
  return {
    index: over.index ?? new ProductIndex(),
    currency: over.currency ?? "LKR",
    pricing:
      over.pricing ??
      ({
        pricingMode: "exclusive",
        taxRates: [],
        at: Date.now(),
        rounding: "half-up",
      } satisfies SellPricingContext),
    operator,
    asOf: over.asOf ?? new Date().toISOString().slice(0, 10),
    blockExpired: over.blockExpired ?? true,
    now: over.now ?? (() => new Date().toISOString()),
    searchCustomers: over.searchCustomers ?? (async () => []),
    quickAddCustomer:
      over.quickAddCustomer ??
      (async ({ name, phone }) => ({ customerId: `local-${phone}`, name, phone })),
    loadBatches: over.loadBatches ?? (async () => []),
    serialStatus: over.serialStatus ?? (() => "unknown"),
    verifyManagerPin: over.verifyManagerPin ?? (async () => null),
    recordOverride: over.recordOverride ?? (() => {}),
  };
}

const SellDataContext = createContext<SellData | null>(null);

export function SellDataProvider({
  value,
  children,
}: {
  value: SellData;
  children: ReactNode;
}): React.JSX.Element {
  return <SellDataContext.Provider value={value}>{children}</SellDataContext.Provider>;
}

export function useSellData(): SellData {
  const data = useContext(SellDataContext);
  if (!data) throw new Error("useSellData must be used within <SellDataProvider>.");
  return data;
}
