/**
 * Selling-screen controller (T22).
 *
 * Owns the draft {@link SellStore}, the dialog state machine, the scan/search
 * submit path and the manager-override gate, and exposes a stable `dispatch` the
 * screen binds to the keymap. Pricing goes through the core; every mutation is a
 * pure reducer applied to the store, so the controller holds UI state only. Kept
 * in one hook so the screen is a thin view and the behaviour is testable by
 * driving `dispatch` / `submitScan` directly.
 */

import { type CartTotals, type Discount, money, multiplyMoney } from "@comdigit/core";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { IndexMatch } from "../scanner/product-index.js";
import {
  type ShiftActions,
  type ShiftDialog,
  useShiftActions,
} from "../shift/use-shift-actions.js";
import { planFefo } from "./batch-pick.js";
import {
  addOverride,
  attachCustomer,
  computeTotals,
  removeLine,
  type SellState,
  SellStore,
  setBatch,
  setLineDiscount,
  setOrderDiscount,
  setPriceOverride,
  setQty,
  setRx,
  setSerials,
} from "./cart-store.js";
import { HoldStore } from "./hold.js";
import {
  actionNeedsOverride,
  buildOverridePayload,
  discountNeedsOverride,
  grantFromPayload,
} from "./overrides.js";
import { buildReturn, buildReverse, type LoadedSale, type ReturnSelection } from "./returns.js";
import { canDispenseRx, rxBlocked } from "./rx.js";
import { type ManagerAuth, type SellData, useSellData } from "./sell-context.js";
import { serialsComplete } from "./serial.js";
import type { CustomerRef, HeldSale, RxRecord, SaleLine, SerialCapture } from "./types.js";

/** The modal currently open, if any. */
export type Dialog =
  | { readonly kind: "none" }
  | { readonly kind: "qty"; readonly lineId: string }
  | { readonly kind: "price"; readonly lineId: string }
  | { readonly kind: "lineDiscount"; readonly lineId: string }
  | { readonly kind: "orderDiscount" }
  | { readonly kind: "customer" }
  | { readonly kind: "batch"; readonly lineId: string }
  | { readonly kind: "serial"; readonly lineId: string }
  | { readonly kind: "rx"; readonly lineId: string }
  | { readonly kind: "hold" }
  | { readonly kind: "priceCheck" }
  | { readonly kind: "palette" }
  | { readonly kind: "reverse" }
  | { readonly kind: "return" }
  | ShiftDialog
  | {
      readonly kind: "override";
      readonly action: string;
      readonly permission: string;
      readonly lineId?: string;
      readonly context?: Readonly<Record<string, number | string>>;
    };

/** A transient status line shown under the scan box. `message` is an i18n key. */
export interface Flash {
  readonly tone: "error" | "ok" | "info";
  readonly message: string;
  readonly vars?: Readonly<Record<string, string | number>>;
}

const UNIT = 1000n;

export interface SellController {
  readonly state: SellState;
  readonly totals: CartTotals | null;
  /** Set when the draft breaches an MRP cap (PH-2) and cannot be priced. */
  readonly totalsError: string | null;
  readonly dialog: Dialog;
  readonly flash: Flash | null;
  readonly pendingQtyMilli: bigint | null;
  readonly store: SellStore;
  setDialog(dialog: Dialog): void;
  closeDialog(): void;
  setFlash(flash: Flash | null): void;
  /** Resolve a keymap action id (selling scope) to its handler. */
  dispatch(actionId: string): void;
  /** Submit the scan/search box value (barcode, search, or an `N*` quantity prefix). */
  submitScan(value: string): Promise<void>;
  /** Route a hardware scan code (focus elsewhere / capture dialog). */
  routeScan(code: string): Promise<void>;
  /** Add a chosen search result (with any pending `N*` quantity), clearing it. */
  pickResult(match: IndexMatch): Promise<void>;
  /** Apply handlers for the dialogs. */
  applyQty(lineId: string, qtyMilli: bigint, unitId?: string): void;
  applyPriceOverride(lineId: string, minor: number | undefined): void;
  applyLineDiscount(lineId: string, discount: Discount | undefined): void;
  applyOrderDiscount(discount: Discount | undefined): void;
  applyCustomer(customer: CustomerRef | undefined): void;
  applySerials(lineId: string, serials: readonly SerialCapture[]): void;
  applyRx(lineId: string, rx: RxRecord): void;
  applyBatchDraws(lineId: string, draws: Parameters<typeof setBatch>[2]): void;
  /** Resolve a manager override: verify the PIN, record it, run the continuation. */
  resolveOverride(pin: string): Promise<boolean>;
  /** Hold the current draft and start a fresh sale. */
  holdCurrent(): void;
  /** Recall a held sale into the current draft. */
  recallHeld(id: string): void;
  /** The held sales, newest first. */
  heldList(): readonly HeldSale[];
  /** Drop a held sale without recalling it. */
  removeHeld(id: string): void;
  /** True while the pay screen is open over the cart. */
  readonly payOpen: boolean;
  /** Leave the pay screen; `completed` true clears the draft for the next sale. */
  closePay(completed: boolean): void;

  // --- Void / reverse / return (T24) ---------------------------------------
  /** Look up a completed sale for the reverse/return dialog (by receipt or id). */
  lookupForReturn(ref: { receiptNo?: string; saleId?: string }): Promise<LoadedSale | null>;
  /** Commit a full reversal of the looked-up sale (F11). */
  submitReverse(form: ReverseForm): Promise<boolean>;
  /** Commit a (partial) return of the looked-up sale, or a blind return (F7). */
  submitReturn(form: ReturnForm): Promise<boolean>;

  /** Shift, cash and close actions (T25). */
  readonly shift: ShiftActions;
}

/** The reverse dialog's submitted values. */
export interface ReverseForm {
  readonly sale: LoadedSale;
  readonly reason: string;
  readonly cardReference?: string;
  readonly offlineReference?: string;
}

/** The return dialog's submitted values. */
export interface ReturnForm {
  readonly sale?: LoadedSale;
  readonly blind?: boolean;
  readonly blindLines?: {
    variantId: string;
    name?: string;
    qtyMilli: number;
    grossMinor: number;
    disposition: "restock" | "writeoff";
    writeoffReason?: string;
  }[];
  readonly selections?: readonly ReturnSelection[];
  readonly reason: string;
  readonly refund: {
    kind: Parameters<typeof buildReturn>[0]["refund"]["kind"];
    cardReference?: string;
  };
}

export function useSellController(): SellController {
  const data = useSellData();
  const storeRef = useRef<SellStore | null>(null);
  if (storeRef.current === null) storeRef.current = new SellStore({ currency: data.currency });
  const store = storeRef.current;

  const state = useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.getState(),
  );

  const holdRef = useRef<HoldStore | null>(null);
  if (holdRef.current === null) holdRef.current = new HoldStore();
  const holds = holdRef.current;

  const [dialog, setDialog] = useState<Dialog>({ kind: "none" });
  const [payOpen, setPayOpen] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [pendingQtyMilli, setPendingQty] = useState<bigint | null>(null);
  // The continuation to run once a manager override is authorised.
  const overrideCont = useRef<((auth: ManagerAuth) => void) | null>(null);

  const closeDialog = useCallback(() => setDialog({ kind: "none" }), []);

  const { totals, totalsError } = useMemo((): {
    totals: CartTotals | null;
    totalsError: string | null;
  } => {
    try {
      return { totals: computeTotals(state.draft, data.pricing), totalsError: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { totals: null, totalsError: message };
    }
  }, [state.draft, data.pricing]);

  // --- Override gate -------------------------------------------------------

  /** Run `onGranted` if the operator may, else open the manager-override dialog. */
  const gate = useCallback(
    (
      permission: string,
      action: string,
      run: () => void,
      opts: {
        lineId?: string;
        context?: Readonly<Record<string, number | string>>;
        /** Force the override even if the operator holds the permission (ceiling breach). */
        force?: boolean;
      } = {},
    ) => {
      if (!opts.force && !actionNeedsOverride(data.operator, permission)) {
        run();
        return;
      }
      overrideCont.current = (auth) => {
        if (!auth.permissions.has(permission)) {
          setFlash({ tone: "error", message: "pos.sell.override.denied" });
          return;
        }
        const payload = buildOverridePayload({
          action,
          operatorId: data.operator.staffId,
          authorisedBy: auth.staffId,
          at: data.now(),
          ...(opts.lineId ? { lineId: opts.lineId } : {}),
          ...(opts.context ? { context: opts.context } : {}),
        });
        data.recordOverride(payload);
        if (opts.lineId)
          store.apply((d) => addOverride(d, opts.lineId as string, grantFromPayload(payload)));
        run();
        setFlash({ tone: "ok", message: "pos.sell.override.recorded" });
      };
      setDialog({
        kind: "override",
        action,
        permission,
        ...(opts.lineId ? { lineId: opts.lineId } : {}),
        ...(opts.context ? { context: opts.context } : {}),
      });
    },
    [data, store],
  );

  const resolveOverride = useCallback(
    async (pin: string): Promise<boolean> => {
      const auth = await data.verifyManagerPin(pin);
      if (!auth) {
        setFlash({ tone: "error", message: "pos.sell.override.denied" });
        return false;
      }
      const cont = overrideCont.current;
      overrideCont.current = null;
      closeDialog();
      cont?.(auth);
      return true;
    },
    [data, closeDialog],
  );

  /** Run with null if the operator may, else after an audited manager override. */
  const authorise = useCallback(
    (permission: string, run: (authorisedBy: string | null) => void): void => {
      if (!actionNeedsOverride(data.operator, permission)) {
        run(null);
        return;
      }
      overrideCont.current = (auth) => {
        if (!auth.permissions.has(permission)) {
          setFlash({ tone: "error", message: "pos.sell.override.denied" });
          return;
        }
        data.recordOverride(
          buildOverridePayload({
            action: permission,
            operatorId: data.operator.staffId,
            authorisedBy: auth.staffId,
            at: data.now(),
          }),
        );
        setFlash({ tone: "ok", message: "pos.sell.override.recorded" });
        run(auth.staffId);
      };
      setDialog({ kind: "override", action: permission, permission });
    },
    [data],
  );

  const shift = useShiftActions({
    data,
    authorise,
    setDialog,
    setFlash,
    cartIsEmpty: useCallback(() => store.getState().draft.lines.length === 0, [store]),
  });

  // --- Add / scan ----------------------------------------------------------

  const addMatch = useCallback(
    async (match: IndexMatch, qtyMilli: bigint): Promise<void> => {
      const { variant, unit } = match;
      if (qtyMilli % UNIT !== 0n && !variant.sellByDecimal) {
        setFlash({ tone: "error", message: "pos.sell.qty.noDecimals" });
        return;
      }
      const lineId = store.addItem(variant, unit, qtyMilli);

      // Batch-tracked: plan FEFO against the terminal's last-synced batch levels.
      if (variant.batchTracked) {
        const batches = await data.loadBatches(variant.variantId);
        const baseMilli = (qtyMilli * unit.factorMilli) / UNIT;
        const plan = planFefo(batches, baseMilli, {
          asOf: data.asOf,
          blockExpired: data.blockExpired,
        });
        store.apply((d) => setBatch(d, lineId, plan.draws));
        if (plan.shortfallMilli > 0n)
          setFlash({ tone: "info", message: "pos.sell.batch.shortfall" });
      }

      // Rx-only: gate the permission, then open the capture dialog.
      if (variant.rxOnly) {
        if (!canDispenseRx(data.operator)) {
          gate(
            "pharmacy.dispense_rx",
            "pharmacy.dispense_rx",
            () => setDialog({ kind: "rx", lineId }),
            {
              lineId,
            },
          );
        } else {
          setDialog({ kind: "rx", lineId });
        }
        return;
      }

      // Serial-tracked: open the capture dialog.
      if (variant.serialType !== "none") {
        setDialog({ kind: "serial", lineId });
      }
    },
    [store, data, gate],
  );

  const resolve = useCallback(
    async (codeOrQuery: string, qtyMilli: bigint): Promise<void> => {
      const exact = data.index.lookupBarcode(codeOrQuery);
      if (exact) {
        await addMatch(exact, qtyMilli);
        return;
      }
      const hits = data.index.search(codeOrQuery, 8);
      const top = hits[0];
      if (top) {
        await addMatch(top, qtyMilli);
        return;
      }
      setFlash({ tone: "error", message: "pos.sell.notFound", vars: { code: codeOrQuery } });
    },
    [data, addMatch],
  );

  const submitScan = useCallback(
    async (value: string): Promise<void> => {
      const raw = value.trim();
      if (raw === "") return;
      setFlash(null);
      const star = /^(\d+(?:\.\d+)?)\*(.*)$/.exec(raw);
      if (star) {
        const qtyMilli = parseQtyMilli(star[1] as string);
        const rest = (star[2] ?? "").trim();
        if (qtyMilli === null) {
          setFlash({ tone: "error", message: "pos.sell.qty.invalid" });
          return;
        }
        if (rest === "") {
          setPendingQty(qtyMilli);
          return;
        }
        await resolve(rest, qtyMilli);
        setPendingQty(null);
        return;
      }
      await resolve(raw, pendingQtyMilli ?? UNIT);
      setPendingQty(null);
    },
    [resolve, pendingQtyMilli],
  );

  const pickResult = useCallback(
    async (match: IndexMatch): Promise<void> => {
      await addMatch(match, pendingQtyMilli ?? UNIT);
      setPendingQty(null);
    },
    [addMatch, pendingQtyMilli],
  );

  const routeScan = useCallback(
    async (code: string): Promise<void> => {
      // A capture dialog (serial) consumes the scan; otherwise add the item.
      if (dialog.kind === "serial") return; // the serial dialog reads the scan itself
      if (dialog.kind !== "none") return; // ignore scans while another dialog is open
      await resolve(code, pendingQtyMilli ?? UNIT);
      setPendingQty(null);
    },
    [dialog, resolve, pendingQtyMilli],
  );

  // --- Dialog apply handlers ----------------------------------------------

  const applyQty = useCallback(
    (lineId: string, qtyMilli: bigint) => {
      store.apply((d) => setQty(d, lineId, qtyMilli));
      closeDialog();
    },
    [store, closeDialog],
  );

  const applyPriceOverride = useCallback(
    (lineId: string, minor: number | undefined) => {
      store.apply((d) => setPriceOverride(d, lineId, minor));
      closeDialog();
    },
    [store, closeDialog],
  );

  const applyLineDiscount = useCallback(
    (lineId: string, discount: Discount | undefined) => {
      closeDialog();
      if (discount === undefined) {
        store.apply((d) => setLineDiscount(d, lineId, undefined));
        return;
      }
      const line = store.getState().draft.lines.find((l) => l.lineId === lineId);
      if (!line) return;
      const unitMinor = line.priceOverrideMinor ?? line.basePriceMinor;
      const base = multiplyMoney(
        money(unitMinor, data.currency),
        { milli: line.qtyMilli },
        "half-up",
      );
      const run = () => store.apply((d) => setLineDiscount(d, lineId, discount));
      if (discountNeedsOverride(data.operator, base, discount, "line")) {
        gate("discount.line", "discount.line", run, { lineId, force: true });
      } else {
        run();
      }
    },
    [store, closeDialog, data, gate],
  );

  const applyOrderDiscount = useCallback(
    (discount: Discount | undefined) => {
      closeDialog();
      if (discount === undefined) {
        store.apply((d) => setOrderDiscount(d, undefined));
        return;
      }
      const base = money(
        totals ? totals.subtotal.minor - totals.lineDiscountTotal.minor : 0n,
        data.currency,
      );
      const run = () => store.apply((d) => setOrderDiscount(d, discount));
      if (discountNeedsOverride(data.operator, base, discount, "order")) {
        gate("discount.order", "discount.order", run, { force: true });
      } else {
        run();
      }
    },
    [store, closeDialog, data, gate, totals],
  );

  const applyCustomer = useCallback(
    (customer: CustomerRef | undefined) => {
      store.apply((d) => attachCustomer(d, customer));
      closeDialog();
    },
    [store, closeDialog],
  );

  const applySerials = useCallback(
    (lineId: string, serials: readonly SerialCapture[]) => {
      store.apply((d) => setSerials(d, lineId, serials));
      closeDialog();
    },
    [store, closeDialog],
  );

  const applyRx = useCallback(
    (lineId: string, rx: RxRecord) => {
      store.apply((d) => setRx(d, lineId, rx));
      closeDialog();
    },
    [store, closeDialog],
  );

  const applyBatchDraws = useCallback(
    (lineId: string, draws: Parameters<typeof setBatch>[2]) => {
      store.apply((d) => setBatch(d, lineId, draws));
      closeDialog();
    },
    [store, closeDialog],
  );

  // --- Action dispatch (keymap) -------------------------------------------

  const holdCurrent = useCallback(() => {
    const draft = store.getState().draft;
    if (draft.lines.length === 0) {
      setFlash({ tone: "info", message: "pos.sell.hold.empty" });
      return;
    }
    holds.hold(draft, data.now());
    store.clear();
    closeDialog();
    setFlash({ tone: "ok", message: "pos.sell.hold.held" });
  }, [store, holds, data, closeDialog]);

  const recallHeld = useCallback(
    (id: string) => {
      const entry = holds.recall(id);
      if (entry) store.replaceDraft(entry.draft);
      closeDialog();
    },
    [store, holds, closeDialog],
  );

  const heldList = useCallback(() => holds.list(), [holds]);
  const removeHeld = useCallback((id: string) => holds.remove(id), [holds]);

  const proceedToPay = useCallback(() => {
    const blockers = saleBlockers(store.getState().draft.lines, data.operator);
    if (blockers) {
      setFlash({ tone: "error", message: blockers });
      return;
    }
    if (totalsError) {
      setFlash({ tone: "error", message: "pos.sell.mrp.blocked" });
      return;
    }
    if (!shift.require()) return;
    setFlash(null);
    closeDialog();
    setPayOpen(true);
  }, [store, data.operator, totalsError, closeDialog, shift]);

  const closePay = useCallback(
    (completed: boolean) => {
      setPayOpen(false);
      if (completed) {
        store.clear();
        setFlash({ tone: "ok", message: "pos.pay.completed" });
      }
    },
    [store],
  );

  // --- Void / reverse / return --------------------------------------------

  // The manager staff id that authorised the current correction via override, if
  // any — threaded into the command so the server records the audited override.
  const correctionAuth = useRef<string | null>(null);

  /** Void the current cart before payment; audits when lines had been scanned. */
  const voidAll = useCallback(() => {
    const draft = store.getState().draft;
    if (draft.lines.length === 0) {
      setFlash({ tone: "info", message: "pos.sell.empty" });
      return;
    }
    const run = () => {
      data.recordVoidAudit({ lineCount: draft.lines.length });
      data.shift.apply({ type: "cart.voided" });
      store.clear();
      closeDialog();
      setFlash({ tone: "ok", message: "pos.sell.void.done" });
    };
    gate("sales.void", "sales.void", run);
  }, [store, data, gate, closeDialog]);

  /** Open a reverse/return, keeping who authorised it. Refunds leave the open shift. */
  const startCorrection = useCallback(
    (permission: string, dialogKind: "reverse" | "return") => {
      if (!shift.require()) return;
      authorise(permission, (authorisedBy) => {
        correctionAuth.current = authorisedBy;
        if (authorisedBy === null) setFlash(null);
        setDialog({ kind: dialogKind });
      });
    },
    [shift, authorise],
  );

  const lookupForReturn = useCallback(
    (ref: { receiptNo?: string; saleId?: string }) => data.loadSaleForReturn(ref),
    [data],
  );

  const submitReverse = useCallback(
    async (form: ReverseForm): Promise<boolean> => {
      const built = buildReverse({
        reverseId: data.newId(),
        commandId: data.newId(),
        sale: form.sale,
        reason: form.reason,
        terminalId: data.terminalId,
        locationId: data.locationId,
        ...shiftContext(data),
        occurredAt: data.now(),
        ...(form.cardReference ? { cardReference: form.cardReference } : {}),
        ...(form.offlineReference ? { offlineReference: form.offlineReference } : {}),
        ...(correctionAuth.current ? { authorisedBy: correctionAuth.current } : {}),
      });
      if (!built.ok) {
        setFlash({ tone: "error", message: `pos.sell.reverse.${built.reason}` });
        return false;
      }
      await data.commitReturn(built.command);
      data.shift.apply(built.command);
      correctionAuth.current = null;
      closeDialog();
      setFlash({ tone: "ok", message: "pos.sell.reverse.done" });
      return true;
    },
    [data, closeDialog],
  );

  const submitReturn = useCallback(
    async (form: ReturnForm): Promise<boolean> => {
      const built = buildReturn({
        returnId: data.newId(),
        commandId: data.newId(),
        ...(form.sale ? { sale: form.sale } : {}),
        ...(form.blind ? { blind: true, blindLines: form.blindLines ?? [] } : {}),
        ...(form.selections ? { selections: form.selections } : {}),
        reason: form.reason,
        terminalId: data.terminalId,
        locationId: data.locationId,
        currency: data.currency,
        ...shiftContext(data),
        occurredAt: data.now(),
        refund: form.refund,
        ...(correctionAuth.current ? { authorisedBy: correctionAuth.current } : {}),
      });
      if (!built.ok) {
        setFlash({ tone: "error", message: `pos.sell.return.${built.reason}` });
        return false;
      }
      await data.commitReturn(built.command);
      data.shift.apply(built.command);
      correctionAuth.current = null;
      closeDialog();
      setFlash({ tone: "ok", message: "pos.sell.return.done" });
      return true;
    },
    [data, closeDialog],
  );

  const dispatch = useCallback(
    (actionId: string): void => {
      const selected = store.selectedLine();
      const noSelection = () => setFlash({ tone: "info", message: "pos.sell.empty" });
      switch (actionId) {
        case "customer.attach":
          setDialog({ kind: "customer" });
          return;
        case "order.discount":
          setDialog({ kind: "orderDiscount" });
          return;
        case "sale.hold":
          setDialog({ kind: "hold" });
          return;
        case "sale.priceCheck":
          setDialog({ kind: "priceCheck" });
          return;
        case "command.palette":
          setDialog({ kind: "palette" });
          return;
        case "cart.lineUp":
          store.move(-1);
          return;
        case "cart.lineDown":
          store.move(1);
          return;
        case "cart.qtyInc":
          if (selected) store.apply((d) => setQty(d, selected.lineId, selected.qtyMilli + UNIT));
          return;
        case "cart.qtyDec":
          if (selected) {
            const next = selected.qtyMilli - UNIT;
            store.apply((d) =>
              next <= 0n ? removeLine(d, selected.lineId) : setQty(d, selected.lineId, next),
            );
          }
          return;
        case "cart.changeQty":
          if (selected) setDialog({ kind: "qty", lineId: selected.lineId });
          else noSelection();
          return;
        case "line.priceOverride":
          if (selected)
            gate(
              "price.override",
              "price.override",
              () => setDialog({ kind: "price", lineId: selected.lineId }),
              { lineId: selected.lineId },
            );
          else noSelection();
          return;
        case "line.discount":
          if (selected) setDialog({ kind: "lineDiscount", lineId: selected.lineId });
          else noSelection();
          return;
        case "line.void":
          if (selected)
            gate(
              "sales.void_line",
              "sales.void_line",
              () => store.apply((d) => removeLine(d, selected.lineId)),
              { lineId: selected.lineId },
            );
          else noSelection();
          return;
        case "sale.pay":
          proceedToPay();
          return;
        case "sale.voidAll":
          voidAll();
          return;
        case "sale.reverse":
          startCorrection("sales.reverse", "reverse");
          return;
        case "sale.return":
          startCorrection("sales.refund", "return");
          return;
        case "shift.menu":
          shift.openMenu();
          return;
        case "cash.noSale":
          shift.noSale();
          return;
        default:
          return;
      }
    },
    [store, gate, proceedToPay, voidAll, startCorrection, shift],
  );

  return {
    state,
    totals,
    totalsError,
    dialog,
    payOpen,
    closePay,
    flash,
    pendingQtyMilli,
    store,
    setDialog,
    closeDialog,
    setFlash,
    dispatch,
    submitScan,
    routeScan,
    pickResult,
    applyQty,
    applyPriceOverride,
    applyLineDiscount,
    applyOrderDiscount,
    applyCustomer,
    applySerials,
    applyRx,
    applyBatchDraws,
    resolveOverride,
    holdCurrent,
    recallHeld,
    heldList,
    removeHeld,
    lookupForReturn,
    submitReverse,
    submitReturn,
    shift,
  };
}

/** The shift a refund is paid from, and its business date (never the clock's, C12). */
function shiftContext(data: SellData): { businessDate: string; shiftId?: string } {
  const open = data.shift.getState().open;
  return open
    ? { businessDate: open.businessDate, shiftId: open.shiftId }
    : { businessDate: data.businessDate };
}

/** Parse a decimal quantity string to milli, or null if malformed / non-positive. */
export function parseQtyMilli(input: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(input.trim());
  if (!m) return null;
  const whole = BigInt(m[1] as string);
  const frac = (m[2] ?? "").padEnd(3, "0");
  const milli = whole * 1000n + BigInt(frac);
  return milli > 0n ? milli : null;
}

/** The first blocker preventing a sale from proceeding to payment, or null. */
export function saleBlockers(lines: readonly SaleLine[], _operator: unknown): string | null {
  if (lines.length === 0) return "pos.sell.empty";
  for (const line of lines) {
    if (rxBlocked(line.rxOnly, line.rx)) return "pos.sell.rx.blocked";
    if (line.serialType !== "none") {
      const needed = Number(line.qtyMilli / 1000n);
      if (!serialsComplete(line.serials.length, needed)) return "pos.sell.serial.progress";
    }
    if (line.batchTracked && line.batch.length === 0) return "pos.sell.batch.title";
  }
  return null;
}
