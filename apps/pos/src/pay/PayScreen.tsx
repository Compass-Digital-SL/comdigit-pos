/**
 * The desktop pay screen (T23).
 *
 * Opened from the selling screen once the cart is ready to settle. It is
 * keyboard-first (keymap `pay` scope): C cash, K card, Q QR, B bank, A on account,
 * L loyalty, X exact, Backspace removes the last tender, Enter completes, Escape
 * goes back. A window-level handler resolves the chord through the registry so the
 * whole payment is drivable without a mouse; dialogs own their keys while open.
 *
 * All money shown here comes from the core settlement — the payable (cash-rounded),
 * the running remaining and the change — never recomputed in the view.
 */

import type { CartTotals } from "@comdigit/core";
import { t } from "@comdigit/i18n";
import { parseToMinorUnits } from "@comdigit/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useRuntime } from "../app/runtime-context.js";
import { chordFromEvent } from "../keymap/index.js";
import { formatMinor } from "../sell/format.js";
import type { SaleDraft } from "../sell/types.js";
import { type PayController, usePayController } from "./use-pay-controller.js";

const TENDER_LABEL: Record<string, string> = {
  cash: "pos.action.payCash",
  card: "pos.action.payCard",
  qr: "pos.action.payQr",
  bank: "pos.action.payBank",
  account: "pos.action.payOnAccount",
  loyalty: "pos.action.payLoyalty",
};

export function PayScreen({
  draft,
  totals,
  onDone,
}: {
  draft: SaleDraft;
  totals: CartTotals;
  onDone: (completed: boolean) => void;
}): React.JSX.Element {
  const runtime = useRuntime();
  const controller = usePayController({ draft, totals, onDone });
  const dialogOpen = controller.dialog.kind !== "none" && controller.dialog.kind !== "done";

  const onAction = useCallback(
    (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (dialogOpen) return; // dialogs own their keys while open
      const actionId = runtime.keymap.resolve("pay", chordFromEvent(event));
      if (!actionId) return;
      event.preventDefault();
      controller.dispatch(actionId);
    },
    [runtime, controller, dialogOpen],
  );

  useEffect(() => {
    window.addEventListener("keydown", onAction);
    return () => window.removeEventListener("keydown", onAction);
  }, [onAction]);

  const s = controller.settlement;
  const currency = draft.currency;
  const flash = controller.flash;

  return (
    <div className="pos-pay" data-testid="pay-screen">
      <div className="pos-pay__main">
        <h1 className="pos-pay__title">{t("pos.pay.title")}</h1>
        <dl className="pos-pay__totals">
          <div>
            <dt>{t("pos.pay.payable")}</dt>
            <dd data-testid="pay-payable">{formatMinor(Number(s.payableMinor), currency)}</dd>
          </div>
          <div>
            <dt>{t("pos.pay.remaining")}</dt>
            <dd data-testid="pay-remaining">{formatMinor(Number(s.remainingMinor), currency)}</dd>
          </div>
          {s.changeMinor > 0n ? (
            <div>
              <dt>{t("pos.pay.change")}</dt>
              <dd data-testid="pay-change">{formatMinor(Number(s.changeMinor), currency)}</dd>
            </div>
          ) : null}
        </dl>

        <ul className="pos-pay__tenders" data-testid="pay-tenders">
          {controller.tenders.map((tender) => (
            <li key={tender.id} className="pos-pay__tender">
              <span>{t(TENDER_LABEL[tender.kind] ?? tender.kind)}</span>
              {tender.card ? (
                <span className="pos-pay__tender-state">
                  {t(`pos.pay.card.${tender.card.state}`)}
                </span>
              ) : null}
              <span>{formatMinor(Number(tender.amountMinor), currency)}</span>
            </li>
          ))}
        </ul>

        {flash ? (
          <p className={`pos-pay__flash pos-pay__flash--${flash.tone}`} role="status">
            {t(flash.message, flash.vars ?? {})}
          </p>
        ) : null}

        <PayHints />
      </div>

      <PayDialogHost controller={controller} currency={currency} />
    </div>
  );
}

function PayHints(): React.JSX.Element {
  const hints = [
    "pos.action.payCash",
    "pos.action.payCard",
    "pos.action.payExact",
    "pos.action.complete",
    "pos.action.payBackToSale",
  ];
  return (
    <ul className="pos-pay__hints">
      {hints.map((h) => (
        <li key={h}>{t(h)}</li>
      ))}
    </ul>
  );
}

/** A plain modal shell shared by the pay dialogs. */
function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop closes on Escape.
    <div
      className="pos-overlay"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className="pos-overlay__panel pos-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="pos-overlay__head">
          <h2>{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

function PayDialogHost({
  controller,
  currency,
}: {
  controller: PayController;
  currency: string;
}): React.JSX.Element | null {
  const d = controller.dialog;
  switch (d.kind) {
    case "none":
      return null;
    case "amount":
      return (
        <AmountDialog
          tender={d.tender}
          currency={currency}
          defaultMinor={controller.settlement.remainingMinor}
          onApply={(minor) => controller.addAmount(d.tender, minor)}
          onCancel={controller.closeDialog}
        />
      );
    case "card":
      return <CardDialog onApply={controller.addCard} onCancel={controller.closeDialog} />;
    case "loyalty":
      return (
        <LoyaltyDialog
          currency={currency}
          onApply={(points, valueMinor) => controller.addLoyalty(points, valueMinor)}
          onCancel={controller.closeDialog}
        />
      );
    case "override":
      return (
        <OverrideDialog
          purpose={d.purpose}
          onSubmit={controller.resolveOverride}
          onCancel={controller.closeDialog}
        />
      );
    case "done":
      return (
        <Modal title={t("pos.pay.completed")} onClose={() => controller.dispatch("pay.complete")}>
          {d.changeMinor > 0n ? (
            <p className="pos-pay__done-change" data-testid="done-change">
              {t("pos.pay.change")}: {formatMinor(Number(d.changeMinor), currency)}
            </p>
          ) : (
            <p>{t("pos.pay.noChange")}</p>
          )}
          <div className="pos-dialog__actions">
            <button
              type="button"
              className="pos-btn pos-btn--primary"
              onClick={() => controller.dispatch("pay.complete")}
            >
              {t("pos.pay.newSale")}
            </button>
          </div>
        </Modal>
      );
    default:
      return null;
  }
}

function AmountDialog({
  tender,
  currency,
  defaultMinor,
  onApply,
  onCancel,
}: {
  tender: "cash" | "qr" | "bank" | "account";
  currency: string;
  defaultMinor: bigint;
  onApply: (minor: bigint) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [value, setValue] = useState(() => (Number(defaultMinor) / 100).toFixed(2));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  const apply = () => {
    const minor = parseToMinorUnits(value, 2);
    if (minor === null) return;
    onApply(BigInt(minor));
  };
  return (
    <Modal title={t(TENDER_LABEL[tender] ?? tender)} onClose={onCancel}>
      <label className="pos-field">
        <span>{t("pos.pay.amount")}</span>
        <input
          ref={ref}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          aria-label={t("pos.pay.amount")}
        />
        <span className="pos-field__suffix">{currency}</span>
      </label>
      <div className="pos-dialog__actions">
        <button type="button" className="pos-btn" onClick={onCancel}>
          {t("pos.sell.cancel")}
        </button>
        <button type="button" className="pos-btn pos-btn--primary" onClick={apply}>
          {t("pos.pay.addTender")}
        </button>
      </div>
    </Modal>
  );
}

function CardDialog({
  onApply,
  onCancel,
}: {
  onApply: (input: {
    outcome: "approved" | "uncertain";
    approvalCode?: string;
    last4?: string;
  }) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [approvalCode, setApprovalCode] = useState("");
  const [last4, setLast4] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const approve = () =>
    onApply({
      outcome: "approved",
      ...(approvalCode.trim() ? { approvalCode: approvalCode.trim() } : {}),
      ...(last4.trim() ? { last4: last4.trim() } : {}),
    });
  return (
    <Modal title={t("pos.action.payCard")} onClose={onCancel}>
      <label className="pos-field">
        <span>{t("pos.pay.card.approvalCode")}</span>
        <input
          ref={ref}
          value={approvalCode}
          onChange={(e) => setApprovalCode(e.target.value)}
          aria-label={t("pos.pay.card.approvalCode")}
        />
      </label>
      <label className="pos-field">
        <span>{t("pos.pay.card.last4")}</span>
        <input
          value={last4}
          onChange={(e) => setLast4(e.target.value)}
          maxLength={4}
          inputMode="numeric"
          aria-label={t("pos.pay.card.last4")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              approve();
            }
          }}
        />
      </label>
      <div className="pos-dialog__actions">
        <button type="button" className="pos-btn" onClick={onCancel}>
          {t("pos.sell.cancel")}
        </button>
        <button type="button" className="pos-btn" onClick={() => onApply({ outcome: "uncertain" })}>
          {t("pos.pay.card.uncertainBtn")}
        </button>
        <button type="button" className="pos-btn pos-btn--primary" onClick={approve}>
          {t("pos.pay.card.approvedBtn")}
        </button>
      </div>
    </Modal>
  );
}

function LoyaltyDialog({
  currency,
  onApply,
  onCancel,
}: {
  currency: string;
  onApply: (points: bigint, valueMinor: bigint) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [points, setPoints] = useState("");
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const apply = () => {
    const p = Number.parseInt(points, 10);
    const minor = parseToMinorUnits(value, 2);
    if (!Number.isFinite(p) || p <= 0 || minor === null) return;
    onApply(BigInt(p), BigInt(minor));
  };
  return (
    <Modal title={t("pos.action.payLoyalty")} onClose={onCancel}>
      <label className="pos-field">
        <span>{t("pos.pay.loyalty.points")}</span>
        <input
          ref={ref}
          inputMode="numeric"
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          aria-label={t("pos.pay.loyalty.points")}
        />
      </label>
      <label className="pos-field">
        <span>{t("pos.pay.amount")}</span>
        <input
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={t("pos.pay.amount")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
        />
        <span className="pos-field__suffix">{currency}</span>
      </label>
      <div className="pos-dialog__actions">
        <button type="button" className="pos-btn" onClick={onCancel}>
          {t("pos.sell.cancel")}
        </button>
        <button type="button" className="pos-btn pos-btn--primary" onClick={apply}>
          {t("pos.pay.addTender")}
        </button>
      </div>
    </Modal>
  );
}

function OverrideDialog({
  purpose,
  onSubmit,
  onCancel,
}: {
  purpose: "card" | "credit";
  onSubmit: (pin: string) => Promise<boolean>;
  onCancel: () => void;
}): React.JSX.Element {
  const [pin, setPin] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const submit = () => {
    void onSubmit(pin);
  };
  return (
    <Modal
      title={t(purpose === "card" ? "pos.pay.override.card" : "pos.pay.override.credit")}
      onClose={onCancel}
    >
      <label className="pos-field">
        <span>{t("pos.pay.override.pin")}</span>
        <input
          ref={ref}
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          aria-label={t("pos.pay.override.pin")}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
      </label>
      <div className="pos-dialog__actions">
        <button type="button" className="pos-btn" onClick={onCancel}>
          {t("pos.sell.cancel")}
        </button>
        <button type="button" className="pos-btn pos-btn--primary" onClick={submit}>
          {t("pos.pay.override.authorise")}
        </button>
      </div>
    </Modal>
  );
}
