/**
 * Shift actions for the selling screen (T25): open, paid in/out, no-sale, X report
 * and blind close. Each checks its permission (or takes a manager override), commits
 * its command, and only then updates the shift, like a sale (ADR-0006).
 */

import type { CardSettlementInput } from "@comdigit/contracts";
import type { DenominationCount } from "@comdigit/core";
import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import type { SellData } from "../sell/sell-context.js";
import {
  buildCashMovement,
  buildShiftClose,
  buildShiftOpen,
  type ClosedShift,
  type ShiftState,
} from "./shift-store.js";

export type ShiftDialog =
  | { readonly kind: "shiftMenu" }
  | { readonly kind: "shiftOpen" }
  | { readonly kind: "shiftCash"; readonly movement: "paid_in" | "paid_out" }
  | { readonly kind: "shiftX" }
  | { readonly kind: "shiftClose" }
  | { readonly kind: "shiftClosed"; readonly closed: ClosedShift };

export interface ShiftActions {
  readonly state: ShiftState;
  openMenu(): void;
  /** True when a shift is open; otherwise prompts the cashier to open one. */
  require(): boolean;
  startOpen(): void;
  startCash(movement: "paid_in" | "paid_out"): void;
  startX(): void;
  startClose(): void;
  noSale(): void;
  /** The submits resolve false when the command could not be saved. */
  submitOpen(form: { businessDate: string; floatMinor: number }): Promise<boolean>;
  submitCash(form: {
    movement: "paid_in" | "paid_out";
    amountMinor: number;
    reason: string;
  }): Promise<boolean>;
  submitClose(form: {
    counts: readonly DenominationCount[];
    settlement: CardSettlementInput | null;
  }): Promise<boolean>;
}

export interface ShiftHost {
  readonly data: SellData;
  /** Run with null if the operator holds the permission, else with the approver. */
  authorise(permission: string, run: (authorisedBy: string | null) => void): void;
  setDialog(dialog: ShiftDialog | { readonly kind: "none" }): void;
  setFlash(flash: { tone: "error" | "ok" | "info"; message: string }): void;
  cartIsEmpty(): boolean;
}

export function useShiftActions(host: ShiftHost): ShiftActions {
  const { data, authorise, setDialog, setFlash, cartIsEmpty } = host;
  const state = useSyncExternalStore(data.shift.subscribe, data.shift.getState);
  /** Who approved the dialog now open, when the operator lacked the permission. */
  const approver = useRef<string | null>(null);
  // Blocks a second Enter before the first commit resolves.
  const busy = useRef(false);

  /** Commit once; a failed write leaves the shift and the dialog as they were. */
  const once = useCallback(
    async (commit: () => Promise<void>): Promise<boolean> => {
      if (busy.current) return true;
      busy.current = true;
      try {
        await commit();
        return true;
      } catch {
        setFlash({ tone: "error", message: "pos.shift.commitFailed" });
        return false;
      } finally {
        busy.current = false;
      }
    },
    [setFlash],
  );

  const start = useCallback(
    (permission: string, dialog: ShiftDialog) =>
      authorise(permission, (authorisedBy) => {
        approver.current = authorisedBy;
        setDialog(dialog);
      }),
    [authorise, setDialog],
  );

  const startOpen = useCallback(() => start("shift.open", { kind: "shiftOpen" }), [start]);

  const require = useCallback((): boolean => {
    if (data.shift.getState().open) return true;
    setFlash({ tone: "info", message: "pos.shift.required" });
    startOpen();
    return false;
  }, [data, setFlash, startOpen]);

  const noSale = useCallback(() => {
    if (!require()) return;
    authorise("cash.no_sale", (authorisedBy) => {
      const shift = data.shift.getState().open;
      if (!shift) return;
      void once(async () => {
        const command = buildCashMovement({
          commandId: data.newId(),
          shift,
          kind: "no_sale",
          amountMinor: 0,
          actorId: data.operator.staffId,
          authorisedBy,
          at: data.now(),
        });
        await data.commitShift(command);
        data.shift.apply(command);
        setDialog({ kind: "none" });
        setFlash({ tone: "ok", message: "pos.shift.noSale.done" });
      });
    });
  }, [data, authorise, once, require, setDialog, setFlash]);

  const startClose = useCallback(() => {
    if (!cartIsEmpty()) {
      setFlash({ tone: "error", message: "pos.shift.close.cartNotEmpty" });
      setDialog({ kind: "none" });
      return;
    }
    start("shift.open", { kind: "shiftClose" });
  }, [cartIsEmpty, start, setDialog, setFlash]);

  const submitOpen = useCallback<ShiftActions["submitOpen"]>(
    (form) =>
      once(async () => {
        const command = buildShiftOpen({
          commandId: data.newId(),
          shiftId: data.newId(),
          terminalId: data.terminalId,
          businessDate: form.businessDate,
          floatMinor: form.floatMinor,
          currency: data.currency,
          openedBy: data.operator.staffId,
          at: data.now(),
        });
        await data.commitShift(command);
        data.shift.apply(command);
        setDialog({ kind: "none" });
        setFlash({ tone: "ok", message: "pos.shift.open.done" });
      }),
    [data, once, setDialog, setFlash],
  );

  const submitCash = useCallback<ShiftActions["submitCash"]>(
    (form) =>
      once(async () => {
        const shift = data.shift.getState().open;
        if (!shift) return;
        const command = buildCashMovement({
          commandId: data.newId(),
          shift,
          kind: form.movement,
          amountMinor: form.amountMinor,
          reason: form.reason,
          actorId: data.operator.staffId,
          authorisedBy: approver.current,
          at: data.now(),
        });
        await data.commitShift(command);
        data.shift.apply(command);
        setDialog({ kind: "none" });
        setFlash({ tone: "ok", message: "pos.shift.cash.done" });
      }),
    [data, once, setDialog, setFlash],
  );

  const submitClose = useCallback<ShiftActions["submitClose"]>(
    (form) =>
      once(async () => {
        const shift = data.shift.getState().open;
        if (!shift) return;
        const { command, closed } = buildShiftClose({
          commandId: data.newId(),
          shift,
          counts: form.counts,
          settlement: form.settlement,
          closedBy: data.operator.staffId,
          authorisedBy: approver.current,
          at: data.now(),
        });
        await data.commitShift(command);
        data.shift.close(command, closed);
        setDialog({ kind: "shiftClosed", closed });
      }),
    [data, once, setDialog],
  );

  return useMemo(
    () => ({
      state,
      openMenu: () => setDialog({ kind: "shiftMenu" }),
      require,
      startOpen,
      startCash: (movement) => start("cash.movement", { kind: "shiftCash", movement }),
      // The X shows the expected cash, so it needs the reconcile permission.
      startX: () => start("cash.reconcile", { kind: "shiftX" }),
      startClose,
      noSale,
      submitOpen,
      submitCash,
      submitClose,
    }),
    [
      state,
      setDialog,
      require,
      startOpen,
      start,
      startClose,
      noSale,
      submitOpen,
      submitCash,
      submitClose,
    ],
  );
}
