/**
 * Pay-screen controller (T23).
 *
 * Owns the tender list, the pay dialogs and the keyboard dispatch for the `pay`
 * scope, and drives completion through the durable commit seam. All money maths
 * goes through `@comdigit/core` ({@link paySettlement}, card safeguards), so the
 * terminal never computes change or a payable by hand. A completed sale is built
 * into a `sale.complete` command and handed to {@link SellData.commitSale}, which
 * persists it to the outbox atomically (ADR-0006) — only then does the screen show
 * change and return to a fresh cart.
 *
 * ADR-0011 recovery: once a card tender is **approved**, the sale can no longer be
 * abandoned — the cashier must complete it (or void the card with a reference).
 * The controller blocks `pay.back` while an approved card is held.
 */

import {
  type CardTenderDetail,
  type CartTotals,
  cardDetail,
  creditWithinLimit,
  hasApprovedCard,
  loyaltyRedeemCap,
  type Settlement,
  type Tender,
  validateCardTender,
} from "@comdigit/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { buildOverridePayload } from "../sell/overrides.js";
import { type ManagerAuth, useSellData } from "../sell/sell-context.js";
import type { SaleDraft } from "../sell/types.js";
import {
  addTender,
  buildSaleComplete,
  makeCardTender,
  makeTender,
  paySettlement,
  receiptNumber,
  removeLastTender,
} from "./pay-store.js";

/** A transient status line (message is an i18n key). */
export interface PayFlash {
  readonly tone: "error" | "ok" | "info";
  readonly message: string;
  readonly vars?: Readonly<Record<string, string | number>>;
}

/** The modal currently open on the pay screen. */
export type PayDialog =
  | { readonly kind: "none" }
  | { readonly kind: "amount"; readonly tender: "cash" | "qr" | "bank" | "account" }
  | { readonly kind: "card" }
  | { readonly kind: "loyalty" }
  /** Manager PIN to authorise a card with missing evidence or an over-limit credit sale. */
  | { readonly kind: "override"; readonly purpose: "card" | "credit"; readonly permission: string }
  /** Completed: shows the change due; Enter returns to a fresh cart. */
  | { readonly kind: "done"; readonly changeMinor: bigint; readonly flags: readonly string[] };

export interface PayController {
  readonly tenders: readonly Tender[];
  readonly settlement: Settlement;
  readonly dialog: PayDialog;
  readonly flash: PayFlash | null;
  readonly busy: boolean;
  /** True once an approved card is held: the sale may no longer be abandoned. */
  readonly locked: boolean;
  setDialog(dialog: PayDialog): void;
  closeDialog(): void;
  dispatch(actionId: string): void;
  /** Add a non-card tender for an explicit amount (amount dialog). */
  addAmount(kind: "cash" | "qr" | "bank" | "account", amountMinor: bigint): void;
  /** Capture a card result (card dialog) and validate the ADR-0011 safeguards. */
  addCard(input: {
    outcome: "approved" | "uncertain";
    approvalCode?: string;
    last4?: string;
    voidReference?: string;
  }): void;
  /** Redeem loyalty points (loyalty dialog), capped offline (sync-protocol C9). */
  addLoyalty(points: bigint, valueMinor: bigint): void;
  /** Resolve a manager PIN to authorise the pending action. */
  resolveOverride(pin: string): Promise<boolean>;
  /** Complete the sale: commit durably, then show change. */
  complete(): Promise<void>;
  /** Attempt to leave the pay screen (blocked while an approved card is held). */
  requestBack(): void;
}

export interface UsePayParams {
  readonly draft: SaleDraft;
  readonly totals: CartTotals;
  /** Return to the cart; `completed` true clears the draft, false keeps it. */
  onDone(completed: boolean): void;
}

export function usePayController({ draft, totals, onDone }: UsePayParams): PayController {
  const data = useSellData();
  const [tenders, setTenders] = useState<readonly Tender[]>([]);
  const [dialog, setDialog] = useState<PayDialog>({ kind: "none" });
  const [flash, setFlash] = useState<PayFlash | null>(null);
  const [busy, setBusy] = useState(false);
  // A synchronous guard against double-submit: `busy` state only updates on the
  // next render, so two fast Enter presses would both pass `if (busy)` and mint
  // two sales (each with its own saleId/commandId, so command dedup can't help).
  const busyRef = useRef(false);
  // The continuation to run once a manager override is authorised.
  const overrideCont = useRef<((auth: ManagerAuth) => void) | null>(null);

  const closeDialog = useCallback(() => setDialog({ kind: "none" }), []);

  const settlement = useMemo(
    () => paySettlement(totals, tenders, data.cashRoundingStep),
    [totals, tenders, data.cashRoundingStep],
  );

  const locked = useMemo(() => hasApprovedCard(tenders), [tenders]);

  /** The amount still owed (0 once covered). */
  const remaining = settlement.remainingMinor;

  // --- Adding tenders ------------------------------------------------------

  const addAmount = useCallback(
    (kind: "cash" | "qr" | "bank" | "account", amountMinor: bigint) => {
      if (amountMinor <= 0n) {
        setFlash({ tone: "error", message: "pos.pay.amount.invalid" });
        return;
      }
      if (kind === "account") {
        const customer = draft.customer;
        if (!customer) {
          setFlash({ tone: "error", message: "pos.pay.account.noCustomer" });
          return;
        }
        const available = BigInt(customer.availableCreditMinor ?? 0);
        const within = creditWithinLimit({ amountMinor, availableCreditMinor: available });
        const add = () =>
          setTenders((ts) =>
            addTender(
              ts,
              makeTender(data.newId(), "account", amountMinor, draft.currency, {
                customerId: customer.customerId,
              }),
            ),
          );
        if (!within) {
          // C8: over the last-synced limit offline → manager override required.
          overrideCont.current = () => {
            add();
            setFlash({ tone: "ok", message: "pos.pay.override.recorded" });
          };
          setDialog({ kind: "override", purpose: "credit", permission: "credit.over_limit" });
          return;
        }
        add();
        closeDialog();
        return;
      }
      setTenders((ts) =>
        addTender(ts, makeTender(data.newId(), kind, amountMinor, draft.currency)),
      );
      closeDialog();
    },
    [data, draft, closeDialog],
  );

  const commitCard = useCallback(
    (detail: CardTenderDetail, amountMinor: bigint) => {
      setTenders((ts) =>
        addTender(ts, makeCardTender(data.newId(), amountMinor, draft.currency, detail)),
      );
      closeDialog();
    },
    [data, draft.currency, closeDialog],
  );

  const addCard = useCallback(
    (input: {
      outcome: "approved" | "uncertain";
      approvalCode?: string;
      last4?: string;
      voidReference?: string;
    }) => {
      // A card tender covers at most the remaining payable (no card over-tender).
      const amountMinor = remaining > 0n ? remaining : 0n;
      if (amountMinor <= 0n) {
        setFlash({ tone: "info", message: "pos.pay.settled" });
        return;
      }
      const check = validateCardTender(input);
      if (!check.ok) {
        // Missing approval code / last4 → a manager may authorise it (audited).
        overrideCont.current = (auth) => {
          const detail = cardDetail({ ...input, authorisedBy: auth.staffId });
          commitCard(detail, amountMinor);
          setFlash({ tone: "ok", message: "pos.pay.override.recorded" });
        };
        setDialog({ kind: "override", purpose: "card", permission: "payments.card_override" });
        return;
      }
      commitCard(cardDetail(input), amountMinor);
    },
    [remaining, commitCard],
  );

  const addLoyalty = useCallback(
    (points: bigint, valueMinor: bigint) => {
      const customer = draft.customer;
      if (!customer) {
        setFlash({ tone: "error", message: "pos.pay.loyalty.noCustomer" });
        return;
      }
      const cap = loyaltyRedeemCap({
        requestedPoints: points,
        offlineAllowance: data.loyaltyOfflineAllowance,
        ...(customer.loyaltyBalance !== undefined
          ? { lastSyncedBalance: customer.loyaltyBalance }
          : {}),
      });
      if (cap <= 0n || points > cap) {
        setFlash({ tone: "error", message: "pos.pay.loyalty.capped", vars: { cap: Number(cap) } });
        return;
      }
      setTenders((ts) =>
        addTender(
          ts,
          makeTender(data.newId(), "loyalty", valueMinor, draft.currency, {
            pointsRedeemed: points,
            customerId: customer.customerId,
          }),
        ),
      );
      closeDialog();
    },
    [data, draft, closeDialog],
  );

  const resolveOverride = useCallback(
    async (pin: string): Promise<boolean> => {
      const current = dialog;
      const auth = await data.verifyManagerPin(pin);
      if (!auth) {
        setFlash({ tone: "error", message: "pos.pay.override.denied" });
        return false;
      }
      // The authorising manager must actually hold the override permission — a
      // valid PIN alone is not enough.
      if (current.kind === "override" && !auth.permissions.has(current.permission)) {
        setFlash({ tone: "error", message: "pos.pay.override.denied" });
        return false;
      }
      // Audit the sensitive override (security.md / CLAUDE.md §Security): a card
      // authorised without evidence, or an over-limit credit sale taken offline.
      if (current.kind === "override") {
        data.recordOverride(
          buildOverridePayload({
            action: current.purpose === "card" ? "payments.card_override" : "credit.over_limit",
            operatorId: data.operator.staffId,
            authorisedBy: auth.staffId,
            at: data.now(),
          }),
        );
      }
      const cont = overrideCont.current;
      overrideCont.current = null;
      closeDialog();
      cont?.(auth);
      return true;
    },
    [data, dialog, closeDialog],
  );

  // --- Completion & recovery ----------------------------------------------

  const complete = useCallback(async () => {
    if (busyRef.current) return;
    if (tenders.some((t) => t.kind === "card" && t.card?.state === "uncertain")) {
      setFlash({ tone: "error", message: "pos.pay.card.unresolved" });
      return;
    }
    if (!settlement.settled) {
      setFlash({ tone: "error", message: "pos.pay.notSettled" });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const seq = data.nextReceiptSeq();
      const shift = data.shift.getState().open;
      const command = buildSaleComplete({
        saleId: data.newId(),
        commandId: data.newId(),
        draft,
        totals,
        tenders,
        settlement,
        terminalId: data.terminalId,
        locationId: data.locationId,
        receiptNo: receiptNumber(data.receiptPrefix, data.terminalCode, seq),
        receiptSeq: seq,
        // The shift sets the business date, never the clock (C12).
        businessDate: shift?.businessDate ?? data.businessDate,
        ...(shift ? { shiftId: shift.shiftId } : {}),
        occurredAt: data.now(),
        pricingMode: data.pricing.pricingMode,
        ...(data.cashRoundingStep ? { cashRoundingStep: data.cashRoundingStep } : {}),
        ...(draft.customer?.availableCreditMinor !== undefined
          ? { availableCreditMinor: draft.customer.availableCreditMinor }
          : {}),
      });
      await data.commitSale(command);
      data.shift.apply(command);
      setDialog({ kind: "done", changeMinor: settlement.changeMinor, flags: [] });
      setFlash({ tone: "ok", message: "pos.pay.completed" });
    } catch {
      // The sale was not persisted — keep the tenders so the cashier can retry.
      setFlash({ tone: "error", message: "pos.pay.commitFailed" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [tenders, settlement, data, draft, totals]);

  const requestBack = useCallback(() => {
    if (locked) {
      // ADR-0011: an approved card cannot be abandoned.
      setFlash({ tone: "error", message: "pos.pay.locked" });
      return;
    }
    onDone(false);
  }, [locked, onDone]);

  // --- Keyboard dispatch (pay scope) --------------------------------------

  const dispatch = useCallback(
    (actionId: string) => {
      setFlash(null);
      switch (actionId) {
        case "pay.cash":
          setDialog({ kind: "amount", tender: "cash" });
          return;
        case "pay.card":
          setDialog({ kind: "card" });
          return;
        case "pay.qr":
          setDialog({ kind: "amount", tender: "qr" });
          return;
        case "pay.bank":
          setDialog({ kind: "amount", tender: "bank" });
          return;
        case "pay.onAccount":
          setDialog({ kind: "amount", tender: "account" });
          return;
        case "pay.loyalty":
          setDialog({ kind: "loyalty" });
          return;
        case "pay.exact":
          if (remaining > 0n) addAmount("cash", remaining);
          else setFlash({ tone: "info", message: "pos.pay.settled" });
          return;
        case "pay.removeTender":
          setTenders((ts) => removeLastTender(ts));
          return;
        case "pay.complete":
          if (dialog.kind === "done") onDone(true);
          else void complete();
          return;
        case "pay.back":
          if (dialog.kind === "done") onDone(true);
          else if (dialog.kind !== "none") closeDialog();
          else requestBack();
          return;
        default:
          return;
      }
    },
    [addAmount, remaining, dialog, complete, onDone, closeDialog, requestBack],
  );

  return {
    tenders,
    settlement,
    dialog,
    flash,
    busy,
    locked,
    setDialog,
    closeDialog,
    dispatch,
    addAmount,
    addCard,
    addLoyalty,
    resolveOverride,
    complete,
    requestBack,
  };
}
