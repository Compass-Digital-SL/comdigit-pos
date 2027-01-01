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

import type { CashRoundingStep } from "@comdigit/core";
import type { ReactNode } from "react";
import { createContext, useContext } from "react";
import type { SaleCompleteCommand } from "../pay/pay-store.js";
import { ProductIndex } from "../scanner/product-index.js";
import { type ShiftCommand, ShiftStore } from "../shift/shift-store.js";
import type { AvailableBatch } from "./batch-pick.js";
import type { SellPricingContext } from "./cart-store.js";
import type { Operator, OverridePayload } from "./overrides.js";
import type { LoadedSale, ReturnCompleteCommand, SaleReverseCommand } from "./returns.js";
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

  // --- Payment & checkout seam (T23) ---------------------------------------
  /** This terminal's id (sale header, receipt number). */
  readonly terminalId: string;
  /** This terminal's receipt-number prefix and short code. */
  readonly receiptPrefix: string;
  readonly terminalCode: string;
  /** The selling location's id (stock movements, sale header). */
  readonly locationId: string;
  /** Cash-rounding step for the payable (ADR-0008); omitted = to the minor unit. */
  readonly cashRoundingStep?: CashRoundingStep;
  /** Points a cashier may redeem offline without a live balance (sync-protocol C9). */
  readonly loyaltyOfflineAllowance: bigint;
  /** Today in the tenant time zone: the default date of a new shift (C12). */
  readonly businessDate: string;
  /** Allocate the next receipt sequence for this terminal (monotonic, durable). */
  nextReceiptSeq(): number;
  /** Mint a UUIDv7 for a sale / command / tender id. */
  newId(): string;
  /**
   * Durably commit a completed sale: persist the `sale.complete` command to the
   * outbox in the same local transaction as any receipt/journal write (ADR-0006),
   * so a crash after this call never loses the sale. Resolves once persisted.
   */
  commitSale(command: SaleCompleteCommand): Promise<void>;

  // --- Void / reverse / return seam (T24) ----------------------------------
  /**
   * Look up a completed sale to reverse or return against — by receipt number or by
   * sale id. Returns `null` when it is unknown to this terminal (offline: only this
   * terminal's own sales are reachable without a lookup; sync-protocol C11).
   */
  loadSaleForReturn(ref: { receiptNo?: string; saleId?: string }): Promise<LoadedSale | null>;
  /**
   * Durably commit a `sale.reverse` or `return.complete` command to the outbox in the
   * same local transaction as any slip/journal write (ADR-0006), so a crash after
   * this call never loses the correction.
   */
  commitReturn(command: SaleReverseCommand | ReturnCompleteCommand): Promise<void>;
  /** Audit a void of a non-empty cart before payment (no sale was ever recorded). */
  recordVoidAudit(detail: { lineCount: number; reason?: string }): void;

  // --- Shift seam (T25) ----------------------------------------------------
  /** The open shift, built from the committed commands. */
  readonly shift: ShiftStore;
  /** Durably commit a `shift.*` command to the outbox (ADR-0006). */
  commitShift(command: ShiftCommand): Promise<void>;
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
      "shift.open",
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
    terminalId: over.terminalId ?? "",
    receiptPrefix: over.receiptPrefix ?? "MN",
    terminalCode: over.terminalCode ?? "01",
    locationId: over.locationId ?? "",
    ...(over.cashRoundingStep !== undefined ? { cashRoundingStep: over.cashRoundingStep } : {}),
    loyaltyOfflineAllowance: over.loyaltyOfflineAllowance ?? 0n,
    businessDate: over.businessDate ?? new Date().toISOString().slice(0, 10),
    nextReceiptSeq: over.nextReceiptSeq ?? (() => 1),
    newId: over.newId ?? (() => crypto.randomUUID()),
    commitSale: over.commitSale ?? (async () => {}),
    loadSaleForReturn: over.loadSaleForReturn ?? (async () => null),
    commitReturn: over.commitReturn ?? (async () => {}),
    recordVoidAudit: over.recordVoidAudit ?? (() => {}),
    shift: over.shift ?? new ShiftStore(),
    commitShift: over.commitShift ?? (async () => {}),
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
