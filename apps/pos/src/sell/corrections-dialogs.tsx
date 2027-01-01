/**
 * Reverse (F11) and return/refund (F7) dialogs (T24). Keyboard-first like the rest
 * of the selling screen: the receipt field autofocuses, Enter looks the sale up,
 * then the reason/refund fields and a confirm button complete the correction. The
 * command assembly and validation live in the controller + `@comdigit/core`; these
 * components render and gather input.
 */

import { t } from "@comdigit/i18n";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { formatMinor } from "./format.js";
import type { LoadedSale, ReturnSelection } from "./returns.js";
import type { SellController } from "./use-sell-controller.js";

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
          <button
            type="button"
            className="pos-btn"
            onClick={onClose}
            aria-label={t("pos.sell.close")}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const REFUND_KINDS = ["cash", "card", "qr", "bank", "account", "loyalty"] as const;

export function ReverseDialog({ controller }: { controller: SellController }): React.JSX.Element {
  const [receiptNo, setReceiptNo] = useState("");
  const [sale, setSale] = useState<LoadedSale | null>(null);
  const [reason, setReason] = useState("");
  const [cardReference, setCardReference] = useState("");
  const [offlineReference, setOfflineReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const receiptRef = useRef<HTMLInputElement>(null);
  useEffect(() => receiptRef.current?.focus(), []);

  const hasCard = !!sale?.tenders.some((tn) => tn.kind === "card" && tn.amountMinor > 0);
  const totalMinor = sale?.tenders.reduce((a, tn) => a + tn.amountMinor, 0) ?? 0;

  const find = async (): Promise<void> => {
    setError(null);
    const found = await controller.lookupForReturn({ receiptNo: receiptNo.trim() });
    if (!found) {
      setError(t("pos.sell.reverse.notFound"));
      setSale(null);
      return;
    }
    setSale(found);
  };

  const confirm = async (): Promise<void> => {
    if (!sale) return;
    await controller.submitReverse({
      sale,
      reason: reason.trim() || "reversal",
      ...(cardReference.trim() ? { cardReference: cardReference.trim() } : {}),
      ...(offlineReference.trim() ? { offlineReference: offlineReference.trim() } : {}),
    });
  };

  return (
    <Modal title={t("pos.sell.reverse.title")} onClose={controller.closeDialog}>
      <label className="pos-field">
        {t("pos.sell.reverse.receipt")}
        <input
          ref={receiptRef}
          className="pos-input"
          value={receiptNo}
          onChange={(e) => setReceiptNo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void find();
            }
          }}
        />
      </label>
      <button type="button" className="pos-btn" onClick={() => void find()}>
        {t("pos.sell.reverse.find")}
      </button>
      {error ? <p className="pos-sell__flash pos-sell__flash--error">{error}</p> : null}
      {sale ? (
        <>
          <p>
            {sale.lines.length} line(s) · {formatMinor(totalMinor, sale.currency)}
          </p>
          <label className="pos-field">
            {t("pos.sell.reverse.reason")}
            <input
              className="pos-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {hasCard ? (
            <label className="pos-field">
              {t("pos.sell.reverse.cardReference")}
              <input
                className="pos-input"
                value={cardReference}
                onChange={(e) => setCardReference(e.target.value)}
              />
            </label>
          ) : null}
          <label className="pos-field">
            {t("pos.sell.reverse.offlineReference")}
            <input
              className="pos-input"
              value={offlineReference}
              onChange={(e) => setOfflineReference(e.target.value)}
            />
          </label>
          <div className="pos-dialog__actions">
            <button type="button" className="pos-btn" onClick={controller.closeDialog}>
              {t("pos.sell.cancel")}
            </button>
            <button
              type="button"
              className="pos-btn pos-btn--primary"
              onClick={() => void confirm()}
            >
              {t("pos.sell.reverse.confirm")}
            </button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}

interface LineEdit {
  qtyMilli: number;
  disposition: "restock" | "writeoff";
  writeoffReason: string;
}

export function ReturnDialog({ controller }: { controller: SellController }): React.JSX.Element {
  const [receiptNo, setReceiptNo] = useState("");
  const [sale, setSale] = useState<LoadedSale | null>(null);
  const [edits, setEdits] = useState<Record<number, LineEdit>>({});
  const [reason, setReason] = useState("");
  const [refundKind, setRefundKind] = useState<(typeof REFUND_KINDS)[number]>("cash");
  const [cardReference, setCardReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const receiptRef = useRef<HTMLInputElement>(null);
  useEffect(() => receiptRef.current?.focus(), []);

  const find = async (): Promise<void> => {
    setError(null);
    const found = await controller.lookupForReturn({ receiptNo: receiptNo.trim() });
    if (!found) {
      setError(t("pos.sell.return.notFound"));
      setSale(null);
      return;
    }
    setSale(found);
    const seed: Record<number, LineEdit> = {};
    for (const l of found.lines) {
      seed[l.lineNo] = { qtyMilli: 0, disposition: "restock", writeoffReason: "" };
    }
    setEdits(seed);
  };

  const setEdit = (lineNo: number, patch: Partial<LineEdit>): void =>
    setEdits((prev) => ({ ...prev, [lineNo]: { ...(prev[lineNo] as LineEdit), ...patch } }));

  const confirm = async (): Promise<void> => {
    if (!sale) return;
    const selections: ReturnSelection[] = [];
    for (const l of sale.lines) {
      const e = edits[l.lineNo];
      if (!e || e.qtyMilli <= 0) continue;
      selections.push({
        saleLineNo: l.lineNo,
        qtyMilli: e.qtyMilli,
        disposition: e.disposition,
        ...(e.disposition === "writeoff" && e.writeoffReason.trim()
          ? { writeoffReason: e.writeoffReason.trim() }
          : {}),
      });
    }
    await controller.submitReturn({
      sale,
      selections,
      reason: reason.trim() || "return",
      refund: {
        kind: refundKind,
        ...(cardReference.trim() ? { cardReference: cardReference.trim() } : {}),
      },
    });
  };

  return (
    <Modal title={t("pos.sell.return.title")} onClose={controller.closeDialog}>
      <label className="pos-field">
        {t("pos.sell.return.receipt")}
        <input
          ref={receiptRef}
          className="pos-input"
          value={receiptNo}
          onChange={(e) => setReceiptNo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void find();
            }
          }}
        />
      </label>
      <button type="button" className="pos-btn" onClick={() => void find()}>
        {t("pos.sell.return.find")}
      </button>
      {error ? <p className="pos-sell__flash pos-sell__flash--error">{error}</p> : null}
      {sale ? (
        <>
          <table className="pos-table">
            <tbody>
              {sale.lines.map((l) => {
                const e = edits[l.lineNo];
                const maxUnits = Math.max(
                  0,
                  Math.floor((l.qtyMilli - (l.returnedMilli ?? 0)) / 1000),
                );
                return (
                  <tr key={l.lineNo}>
                    <td>{l.name ?? l.variantId}</td>
                    <td>
                      <input
                        type="number"
                        className="pos-input"
                        aria-label={`${t("pos.sell.return.qty")} ${l.name ?? l.lineNo}`}
                        min={0}
                        max={maxUnits}
                        value={e ? e.qtyMilli / 1000 : 0}
                        onChange={(ev) =>
                          setEdit(l.lineNo, {
                            qtyMilli: Math.round(Number(ev.target.value) * 1000),
                          })
                        }
                      />
                    </td>
                    <td>
                      <select
                        className="pos-input"
                        aria-label={`${t("pos.sell.return.disposition")} ${l.name ?? l.lineNo}`}
                        value={e?.disposition ?? "restock"}
                        onChange={(ev) =>
                          setEdit(l.lineNo, {
                            disposition: ev.target.value as "restock" | "writeoff",
                          })
                        }
                      >
                        <option value="restock">{t("pos.sell.return.restock")}</option>
                        <option value="writeoff">{t("pos.sell.return.writeoff")}</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <label className="pos-field">
            {t("pos.sell.return.reason")}
            <input
              className="pos-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <label className="pos-field">
            {t("pos.sell.return.refundMethod")}
            <select
              className="pos-input"
              value={refundKind}
              onChange={(e) => setRefundKind(e.target.value as (typeof REFUND_KINDS)[number])}
            >
              {REFUND_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          {refundKind === "card" ? (
            <label className="pos-field">
              {t("pos.sell.return.cardReference")}
              <input
                className="pos-input"
                value={cardReference}
                onChange={(e) => setCardReference(e.target.value)}
              />
            </label>
          ) : null}
          <div className="pos-dialog__actions">
            <button type="button" className="pos-btn" onClick={controller.closeDialog}>
              {t("pos.sell.cancel")}
            </button>
            <button
              type="button"
              className="pos-btn pos-btn--primary"
              onClick={() => void confirm()}
            >
              {t("pos.sell.return.confirm")}
            </button>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
