/**
 * Shift dialogs (T25): menu (Alt+S), open, paid in/out, X report, the two-step blind
 * close (count, then bank report) and the Z. Keyboard-first: number keys pick from
 * the menu, Enter moves through the count. The close steps never read the shift's
 * cash, so nothing on them can give the expected amount away.
 */

import type { CardSettlementInput } from "@comdigit/contracts";
import {
  type BankSettlementLine,
  countedCash,
  type DenominationCount,
  denominationsFor,
  parseSettlementCsv,
} from "@comdigit/core";
import { t } from "@comdigit/i18n";
import { formatMinorUnits, parseToMinorUnits } from "@comdigit/ui";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { formatMinor } from "../sell/format.js";
import { Modal } from "../sell/modal.js";
import { useSellData } from "../sell/sell-context.js";
import { ShiftReportView } from "./shift-report-view.js";
import { type ClosedShift, shiftReport } from "./shift-store.js";
import type { ShiftActions, ShiftDialog } from "./use-shift-actions.js";

interface Props {
  readonly shift: ShiftActions;
  readonly onClose: () => void;
}

export function ShiftDialogHost({
  dialog,
  shift,
  onClose,
}: Props & { readonly dialog: ShiftDialog }): React.JSX.Element {
  switch (dialog.kind) {
    case "shiftMenu":
      return <MenuDialog shift={shift} onClose={onClose} />;
    case "shiftOpen":
      return <OpenDialog shift={shift} onClose={onClose} />;
    case "shiftCash":
      return <CashDialog shift={shift} onClose={onClose} movement={dialog.movement} />;
    case "shiftX":
      return <XReportDialog shift={shift} onClose={onClose} />;
    case "shiftClose":
      return <CloseDialog shift={shift} onClose={onClose} />;
    case "shiftClosed":
      return <ClosedDialog closed={dialog.closed} onClose={onClose} />;
  }
}

/** Focus the element when the dialog opens. */
function useAutoFocus<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

/** Show a failed save in the dialog, which covers the screen's own message. */
async function report(saved: Promise<boolean>, setError: (m: string) => void): Promise<void> {
  if (!(await saved)) setError(t("pos.shift.commitFailed"));
}

/** A typed amount that must be at least `min` minor units, or null. */
function parseAmount(text: string, min: number): number | null {
  const minor = parseToMinorUnits(text);
  return minor !== null && minor >= min ? minor : null;
}

function MenuDialog({ shift, onClose }: Props): React.JSX.Element {
  const { open, lastClosed } = shift.state;
  const [reprint, setReprint] = useState(false);
  const first = useAutoFocus<HTMLButtonElement>();
  if (reprint && lastClosed) return <ClosedDialog closed={lastClosed} onClose={onClose} />;

  const items: { key: string; label: string; run: () => void }[] = open
    ? [
        { key: "paidIn", label: t("pos.shift.menu.paidIn"), run: () => shift.startCash("paid_in") },
        {
          key: "paidOut",
          label: t("pos.shift.menu.paidOut"),
          run: () => shift.startCash("paid_out"),
        },
        { key: "noSale", label: t("pos.action.noSale"), run: shift.noSale },
        { key: "x", label: t("pos.shift.report.x"), run: shift.startX },
        { key: "close", label: t("pos.shift.menu.close"), run: shift.startClose },
      ]
    : [{ key: "open", label: t("pos.shift.open.title"), run: shift.startOpen }];
  if (!open && lastClosed) {
    items.push({ key: "z", label: t("pos.shift.menu.reprintZ"), run: () => setReprint(true) });
  }

  return (
    <Modal title={t("pos.action.shiftMenu")} onClose={onClose}>
      <p className="pos-muted">
        {open
          ? t("pos.shift.menu.status", { date: open.businessDate, staff: open.openedBy })
          : t("pos.shift.menu.none")}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: number-key shortcuts for the buttons inside. */}
      <div
        className="pos-shift__menu"
        onKeyDown={(e) => {
          const item = items[Number(e.key) - 1];
          if (!item) return;
          e.preventDefault();
          item.run();
        }}
      >
        {items.map((item, i) => (
          <button
            key={item.key}
            ref={i === 0 ? first : undefined}
            type="button"
            className="pos-btn"
            onClick={item.run}
          >
            <kbd>{i + 1}</kbd> {item.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Actions({ submitLabel, onCancel }: { submitLabel: string; onCancel: () => void }) {
  return (
    <div className="pos-dialog__actions">
      <button type="button" className="pos-btn" onClick={onCancel}>
        {t("pos.sell.cancel")}
      </button>
      <button type="submit" className="pos-btn pos-btn--primary">
        {submitLabel}
      </button>
    </div>
  );
}

function ErrorLine({ message }: { message: string }): React.JSX.Element | null {
  return message ? (
    <p className="pos-error" role="alert">
      {message}
    </p>
  ) : null;
}

function OpenDialog({ shift, onClose }: Props): React.JSX.Element {
  const data = useSellData();
  const [businessDate, setBusinessDate] = useState(data.businessDate);
  const [float, setFloat] = useState("");
  const [error, setError] = useState("");
  const floatRef = useAutoFocus<HTMLInputElement>();

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const floatMinor = parseAmount(float, 0);
    if (floatMinor === null) {
      setError(t("pos.shift.amountInvalid"));
      return;
    }
    if (!businessDate) {
      setError(t("pos.shift.open.dateRequired"));
      return;
    }
    void report(shift.submitOpen({ businessDate, floatMinor }), setError);
  };

  return (
    <Modal title={t("pos.shift.open.title")} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <label className="pos-field">
          {t("pos.shift.open.float")}
          <input
            ref={floatRef}
            className="pos-input"
            inputMode="decimal"
            value={float}
            onChange={(e) => setFloat(e.target.value)}
          />
        </label>
        <label className="pos-field">
          {t("pos.shift.open.businessDate")}
          <input
            type="date"
            className="pos-input"
            value={businessDate}
            onChange={(e) => setBusinessDate(e.target.value)}
          />
        </label>
        <p className="pos-muted">{t("pos.shift.open.dateHint")}</p>
        <ErrorLine message={error} />
        <Actions submitLabel={t("pos.shift.open.title")} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function CashDialog({
  shift,
  onClose,
  movement,
}: Props & { movement: "paid_in" | "paid_out" }): React.JSX.Element {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const amountRef = useAutoFocus<HTMLInputElement>();
  const title = t(movement === "paid_in" ? "pos.shift.menu.paidIn" : "pos.shift.menu.paidOut");

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const amountMinor = parseAmount(amount, 1);
    if (amountMinor === null) {
      setError(t("pos.pay.amount.invalid"));
      return;
    }
    if (reason.trim() === "") {
      setError(t("pos.shift.cash.reasonRequired"));
      return;
    }
    void report(shift.submitCash({ movement, amountMinor, reason: reason.trim() }), setError);
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <label className="pos-field">
          {t("pos.pay.amount")}
          <input
            ref={amountRef}
            className="pos-input"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label className="pos-field">
          {t("pos.shift.cash.reason")}
          <input
            className="pos-input"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <ErrorLine message={error} />
        <Actions submitLabel={title} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function PrintActions({ onClose }: { onClose: () => void }): React.JSX.Element {
  const doneRef = useAutoFocus<HTMLButtonElement>();
  return (
    <div className="pos-dialog__actions">
      <button type="button" className="pos-btn" onClick={() => window.print()}>
        {t("pos.shift.report.print")}
      </button>
      <button ref={doneRef} type="button" className="pos-btn pos-btn--primary" onClick={onClose}>
        {t("pos.sell.close")}
      </button>
    </div>
  );
}

function XReportDialog({ shift, onClose }: Props): React.JSX.Element | null {
  const data = useSellData();
  const { open } = shift.state;
  if (!open) return null;
  return (
    <Modal title={t("pos.shift.report.x")} onClose={onClose}>
      <ShiftReportView shift={open} report={shiftReport(open)} terminalCode={data.terminalCode} />
      <PrintActions onClose={onClose} />
    </Modal>
  );
}

// --- Blind close -------------------------------------------------------------

function CloseDialog({ shift, onClose }: Props): React.JSX.Element {
  const [counts, setCounts] = useState<readonly DenominationCount[] | null>(null);
  return (
    <Modal title={t("pos.shift.close.title")} onClose={onClose}>
      {counts === null ? (
        <CountStep onNext={setCounts} onCancel={onClose} />
      ) : (
        <SettlementStep
          onSubmit={(settlement) => shift.submitClose({ counts, settlement })}
          onCancel={onClose}
        />
      )}
    </Modal>
  );
}

/** Enter moves to the next field; on the last one it submits the form. */
function advanceOnEnter(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key !== "Enter" || !e.currentTarget.form) return;
  const fields = [...e.currentTarget.form.querySelectorAll("input")];
  const next = fields[fields.indexOf(e.currentTarget) + 1];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

const MAX_PIECES = 100_000;

function CountStep({
  onNext,
  onCancel,
}: {
  onNext: (counts: readonly DenominationCount[]) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { currency } = useSellData();
  const denominations = denominationsFor(currency);
  const [pieces, setPieces] = useState<Readonly<Record<number, string>>>({});
  const [error, setError] = useState("");
  const first = useAutoFocus<HTMLInputElement>();

  const counts = denominations.map((denominationMinor) => ({
    denominationMinor,
    quantity: Number(pieces[denominationMinor] || "0"),
  }));
  const valid = counts.every((c) => c.quantity <= MAX_PIECES);

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!valid) {
      setError(t("pos.shift.close.countInvalid"));
      return;
    }
    // A drawer never counted is not an empty drawer: one field must be filled in.
    if (Object.values(pieces).every((p) => p === "")) {
      setError(t("pos.shift.close.countRequired"));
      return;
    }
    onNext(counts);
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="pos-muted">{t("pos.shift.close.countHint")}</p>
      <div className="pos-shift__counts">
        {denominations.map((d, i) => (
          <label key={d}>
            <span>{formatMinor(d, currency)}</span>
            <input
              ref={i === 0 ? first : undefined}
              className="pos-input pos-input--sm"
              inputMode="numeric"
              value={pieces[d] ?? ""}
              onChange={(e) =>
                setPieces({ ...pieces, [d]: e.target.value.replace(/\D/g, "").slice(0, 7) })
              }
              onKeyDown={advanceOnEnter}
            />
          </label>
        ))}
      </div>
      <p className="pos-shift__total">
        {t("pos.shift.report.counted")}{" "}
        <strong data-testid="counted-total">
          {formatMinor(Number(countedCash(counts)), currency)}
        </strong>
      </p>
      <ErrorLine message={error} />
      <Actions submitLabel={t("pos.shift.close.next")} onCancel={onCancel} />
    </form>
  );
}

const EMPTY_LINE = { approvalCode: "", last4: "", amount: "" };

/** Enter or import the bank machine's settlement report. */
function SettlementStep({
  onSubmit,
  onCancel,
}: {
  onSubmit: (settlement: CardSettlementInput | null) => Promise<boolean>;
  onCancel: () => void;
}): React.JSX.Element {
  const { currency } = useSellData();
  const [lines, setLines] = useState<readonly BankSettlementLine[]>([]);
  const [imported, setImported] = useState(false);
  const [draft, setDraft] = useState(EMPTY_LINE);
  const [reported, setReported] = useState("");
  const [reference, setReference] = useState("");
  const [noReport, setNoReport] = useState(false);
  const [error, setError] = useState("");
  const codeRef = useAutoFocus<HTMLInputElement>();
  const lineTotal = lines.reduce((acc, l) => acc + l.amountMinor, 0n);

  const addLine = (): void => {
    const amountMinor = parseToMinorUnits(draft.amount);
    const approvalCode = draft.approvalCode.trim();
    if (!approvalCode || amountMinor === null || !/^(\d{4})?$/.test(draft.last4)) {
      setError(t("pos.shift.cards.lineInvalid"));
      return;
    }
    setLines([
      ...lines,
      { approvalCode, last4: draft.last4 || null, amountMinor: BigInt(amountMinor) },
    ]);
    setDraft(EMPTY_LINE);
    setError("");
    codeRef.current?.focus();
  };

  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    // An unreadable file reads as empty.
    const parsed = parseSettlementCsv(await file.text().catch(() => ""));
    if (!parsed.ok) {
      setError(t(`pos.shift.cards.importError.${parsed.reason}`, { row: parsed.row ?? 0 }));
      return;
    }
    const total = parsed.lines.reduce((acc, l) => acc + l.amountMinor, 0n);
    setLines(parsed.lines);
    setImported(true);
    setReported((prev) => prev || formatMinorUnits(Number(total)));
    setError("");
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (noReport) {
      void report(onSubmit(null), setError);
      return;
    }
    if (Object.values(draft).some((v) => v.trim() !== "")) {
      setError(t("pos.shift.cards.linePending"));
      return;
    }
    const reportedMinor = parseToMinorUnits(reported);
    if (reportedMinor === null) {
      setError(t("pos.shift.cards.totalRequired"));
      return;
    }
    const settlement: CardSettlementInput = {
      source: imported ? "import" : "manual",
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      reportedMinor,
      lines: lines.map((l) => ({ ...l, amountMinor: Number(l.amountMinor) })),
    };
    void report(onSubmit(settlement), setError);
  };

  const field = (name: keyof typeof EMPTY_LINE, label: string, max: number) => (
    <label className="pos-field">
      {label}
      <input
        ref={name === "approvalCode" ? codeRef : undefined}
        className="pos-input pos-input--sm"
        maxLength={max}
        disabled={noReport}
        value={draft[name]}
        onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          addLine();
        }}
      />
    </label>
  );

  return (
    <form onSubmit={submit} noValidate>
      <h3>{t("pos.shift.cards.title")}</h3>
      <p className="pos-muted">{t("pos.shift.cards.hint")}</p>
      <div className="pos-shift__line">
        {field("approvalCode", t("pos.pay.card.approvalCode"), 64)}
        {field("last4", t("pos.pay.card.last4"), 4)}
        {field("amount", t("pos.pay.amount"), 20)}
        <button type="button" className="pos-btn" disabled={noReport} onClick={addLine}>
          {t("pos.shift.cards.addLine")}
        </button>
      </div>
      {lines.length > 0 ? (
        <>
          <ul className="pos-shift__lines">
            {lines.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: identical lines are legitimate.
              <li key={i}>
                <span>
                  {l.approvalCode} {l.last4 ? `•••• ${l.last4}` : ""}
                </span>
                <span>{formatMinor(Number(l.amountMinor), currency)}</span>
                <button
                  type="button"
                  className="pos-btn"
                  aria-label={`${t("pos.sell.remove")} ${l.approvalCode}`}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <p className="pos-muted">
            {t("pos.shift.cards.lineTotal", {
              count: lines.length,
              amount: formatMinor(Number(lineTotal), currency),
            })}
          </p>
        </>
      ) : null}
      <label className="pos-field">
        {t("pos.shift.cards.import")}
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={noReport}
          onChange={(e) => void importFile(e.target.files?.[0])}
        />
      </label>
      <label className="pos-field">
        {t("pos.shift.cards.reported")}
        <input
          className="pos-input"
          inputMode="decimal"
          disabled={noReport}
          value={reported}
          onChange={(e) => setReported(e.target.value)}
        />
      </label>
      <label className="pos-field">
        {t("pos.shift.cards.reference")}
        <input
          className="pos-input"
          maxLength={64}
          disabled={noReport}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </label>
      <label className="pos-shift__check">
        <input type="checkbox" checked={noReport} onChange={(e) => setNoReport(e.target.checked)} />
        {t("pos.shift.cards.noReport")}
      </label>
      <ErrorLine message={error} />
      <Actions submitLabel={t("pos.shift.close.submit")} onCancel={onCancel} />
    </form>
  );
}

function CardResult({ closed }: { closed: ClosedShift }): React.JSX.Element {
  const { cards, shift } = closed;
  if (!cards) {
    return (
      <p className={shift.cards.length > 0 ? "pos-error" : "pos-muted"}>
        {t(shift.cards.length > 0 ? "pos.shift.cards.notChecked" : "pos.shift.cards.none")}
      </p>
    );
  }
  const open = [
    ...cards.unmatchedPos.map((row) => ({ label: t("pos.shift.cards.onlyPos"), row })),
    ...cards.unmatchedBank.map((row) => ({ label: t("pos.shift.cards.onlyBank"), row })),
    ...cards.uncertain.map(({ pos: row }) => ({ label: t("pos.pay.card.uncertainBtn"), row })),
  ];
  return (
    <section data-testid="card-result">
      <h3>{t("pos.shift.cards.title")}</h3>
      <p className={open.length === 0 ? "pos-ok" : undefined}>
        {t("pos.shift.cards.matched", { count: cards.matched.length })}
      </p>
      {open.length > 0 ? (
        <>
          <p className="pos-error">{t("pos.shift.cards.unmatched", { count: open.length })}</p>
          <ul className="pos-shift__lines">
            {open.map(({ label, row }, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a static list; codes may repeat.
              <li key={i}>
                <span>
                  {label}: {row.approvalCode ?? "—"} {row.last4 ? `•••• ${row.last4}` : ""}
                </span>
                <span>{formatMinor(Number(row.amountMinor), shift.currency)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function ClosedDialog({
  closed,
  onClose,
}: {
  closed: ClosedShift;
  onClose: () => void;
}): React.JSX.Element {
  const data = useSellData();
  return (
    <Modal title={t("pos.shift.closed.title")} onClose={onClose}>
      <ShiftReportView
        shift={closed.shift}
        report={closed.report}
        closed={closed}
        terminalCode={data.terminalCode}
      />
      <CardResult closed={closed} />
      <PrintActions onClose={onClose} />
    </Modal>
  );
}
