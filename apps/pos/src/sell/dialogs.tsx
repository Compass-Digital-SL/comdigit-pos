/**
 * Selling-screen dialogs (T22): quantity, price override, line/order discount,
 * customer attach, batch picker, serial capture, Rx capture, hold/recall, price
 * check, command palette and the manager-override prompt. Each is keyboard-first
 * (first field autofocused, Enter applies, Escape closes) so the whole sale can be
 * built without a mouse. Behaviour lives in the controller; these render and
 * validate input.
 */

import { t } from "@comdigit/i18n";
import { parseToMinorUnits } from "@comdigit/ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "../app/runtime-context.js";
import type { AvailableBatch } from "./batch-pick.js";
import { drawTotalMilli, planFefo, planManual } from "./batch-pick.js";
import { lineMrpMinor } from "./cart-store.js";
import { ReturnDialog, ReverseDialog } from "./corrections-dialogs.js";
import { formatMinor, formatQtyMilli } from "./format.js";
import { validateRx } from "./rx.js";
import { useSellData } from "./sell-context.js";
import { checkSerial } from "./serial.js";
import type { BatchDraw, CustomerRef, SaleLine, SerialCapture } from "./types.js";
import { type Dialog, parseQtyMilli, type SellController } from "./use-sell-controller.js";

/** A plain modal shell: dimmed backdrop, focus-holding panel, Escape to close. */
function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element | null {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop closes on click/Escape.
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

function DialogActions({
  onApply,
  applyLabel,
  applyDisabled,
  onCancel,
}: {
  onApply: () => void;
  applyLabel?: string;
  applyDisabled?: boolean;
  onCancel: () => void;
}): React.JSX.Element | null {
  return (
    <div className="pos-dialog__actions">
      <button type="button" className="pos-btn" onClick={onCancel}>
        {t("pos.sell.cancel")}
      </button>
      <button
        type="button"
        className="pos-btn pos-btn--primary"
        onClick={onApply}
        disabled={applyDisabled}
      >
        {applyLabel ?? t("pos.sell.apply")}
      </button>
    </div>
  );
}

function lineOf(controller: SellController, lineId: string): SaleLine | undefined {
  return controller.state.draft.lines.find((l) => l.lineId === lineId);
}

// ---------------------------------------------------------------------------

function QtyDialog({
  controller,
  lineId,
}: {
  controller: SellController;
  lineId: string;
}): React.JSX.Element | null {
  const data = useSellData();
  const line = lineOf(controller, lineId);
  const variant = line ? data.index.getVariant(line.variantId) : undefined;
  const units =
    variant?.units ??
    (line
      ? [
          {
            unitId: line.unitId,
            unitLabel: line.unitLabel,
            factorMilli: line.factorMilli,
            unitPriceMinor: line.basePriceMinor,
          },
        ]
      : []);
  const [value, setValue] = useState(line ? formatQtyMilli(line.qtyMilli) : "1");
  const [unitId, setUnitId] = useState(line?.unitId ?? "");
  const [error, setError] = useState("");

  if (!line) return null;

  function apply(): void {
    if (!line) return;
    const qtyMilli = parseQtyMilli(value);
    if (qtyMilli === null) {
      setError(t("pos.sell.qty.invalid"));
      return;
    }
    if (qtyMilli % 1000n !== 0n && !line.sellByDecimal) {
      setError(t("pos.sell.qty.noDecimals"));
      return;
    }
    const chosen = units.find((u) => u.unitId === unitId);
    if (chosen && chosen.unitId !== line.unitId) {
      controller.store.apply((d) => {
        const withUnit = d.lines.map((l) =>
          l.lineId === lineId
            ? {
                ...l,
                unitId: chosen.unitId,
                unitLabel: chosen.unitLabel,
                factorMilli: chosen.factorMilli,
                basePriceMinor: chosen.unitPriceMinor,
              }
            : l,
        );
        return { ...d, lines: withUnit };
      });
    }
    controller.applyQty(lineId, qtyMilli);
  }

  return (
    <Modal title={t("pos.sell.qty.title")} onClose={controller.closeDialog}>
      <label className="pos-field">
        {t("pos.sell.qty.label")}
        <input
          className="pos-input"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
          autoFocus
        />
      </label>
      {line.sellByDecimal ? <p className="pos-muted">{t("pos.sell.qty.decimalHint")}</p> : null}
      {units.length > 1 ? (
        <label className="pos-field">
          {t("pos.sell.qty.unit")}
          <select className="pos-input" value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {units.map((u) => (
              <option key={u.unitId} value={u.unitId}>
                {u.unitLabel}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {error ? <p className="pos-error">{error}</p> : null}
      <DialogActions onApply={apply} onCancel={controller.closeDialog} />
    </Modal>
  );
}

function PriceOverrideDialog({
  controller,
  lineId,
}: {
  controller: SellController;
  lineId: string;
}): React.JSX.Element | null {
  const data = useSellData();
  const line = lineOf(controller, lineId);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  if (!line) return null;
  const cap = lineMrpMinor(line);

  function apply(): void {
    const minor = parseToMinorUnits(value, 2);
    if (minor === null || minor < 0) {
      setError(t("pos.sell.qty.invalid"));
      return;
    }
    if (cap !== null && BigInt(minor) > cap) {
      setError(
        t("pos.sell.priceOverride.mrpBlocked", { mrp: formatMinor(Number(cap), data.currency) }),
      );
      return;
    }
    controller.applyPriceOverride(lineId, minor);
  }

  return (
    <Modal title={t("pos.sell.priceOverride.title")} onClose={controller.closeDialog}>
      <label className="pos-field">
        {t("pos.sell.priceOverride.label")}
        <input
          className="pos-input"
          inputMode="decimal"
          value={value}
          placeholder={formatMinor(line.basePriceMinor, data.currency)}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
          autoFocus
        />
      </label>
      {cap !== null ? (
        <p className="pos-muted">
          {t("pos.sell.mrp", { amount: formatMinor(Number(cap), data.currency) })}
        </p>
      ) : null}
      {error ? (
        <p className="pos-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions onApply={apply} onCancel={controller.closeDialog} />
    </Modal>
  );
}

function DiscountDialog({
  controller,
  scope,
  lineId,
}: {
  controller: SellController;
  scope: "line" | "order";
  lineId?: string;
}): React.JSX.Element | null {
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const data = useSellData();

  function apply(): void {
    if (value.trim() === "") {
      // Clearing the discount.
      if (scope === "line" && lineId) controller.applyLineDiscount(lineId, undefined);
      else controller.applyOrderDiscount(undefined);
      return;
    }
    if (kind === "percent") {
      const minor = parseToMinorUnits(value, 2); // percent with 2 dp → ppm via ×100
      if (minor === null || minor < 0) {
        setError(t("pos.sell.qty.invalid"));
        return;
      }
      const ppm = minor * 100; // 10.00% → 1000 (minor) → 100000 ppm
      const discount = { kind: "percent" as const, ppm };
      if (scope === "line" && lineId) controller.applyLineDiscount(lineId, discount);
      else controller.applyOrderDiscount(discount);
      return;
    }
    const minor = parseToMinorUnits(value, 2);
    if (minor === null || minor < 0) {
      setError(t("pos.sell.qty.invalid"));
      return;
    }
    const discount = {
      kind: "amount" as const,
      amount: { minor: BigInt(minor), currency: data.currency },
    };
    if (scope === "line" && lineId) controller.applyLineDiscount(lineId, discount);
    else controller.applyOrderDiscount(discount);
  }

  return (
    <Modal title={t("pos.sell.discount.title")} onClose={controller.closeDialog}>
      <div className="pos-dialog__seg">
        <button
          type="button"
          className={kind === "percent" ? "pos-btn pos-btn--primary" : "pos-btn"}
          onClick={() => setKind("percent")}
        >
          {t("pos.sell.discount.percent")}
        </button>
        <button
          type="button"
          className={kind === "amount" ? "pos-btn pos-btn--primary" : "pos-btn"}
          onClick={() => setKind("amount")}
        >
          {t("pos.sell.discount.amount")}
        </button>
      </div>
      <label className="pos-field">
        {t("pos.sell.discount.value")}
        <input
          className="pos-input"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && apply()}
          // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
          autoFocus
        />
      </label>
      {error ? <p className="pos-error">{error}</p> : null}
      <DialogActions onApply={apply} onCancel={controller.closeDialog} />
    </Modal>
  );
}

function CustomerDialog({ controller }: { controller: SellController }): React.JSX.Element | null {
  const data = useSellData();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly CustomerRef[]>([]);
  const [name, setName] = useState("");

  async function search(): Promise<void> {
    setResults(await data.searchCustomers(query));
  }

  async function quickAdd(): Promise<void> {
    if (name.trim() === "" || query.trim() === "") return;
    const customer = await data.quickAddCustomer({ name: name.trim(), phone: query.trim() });
    controller.applyCustomer(customer);
  }

  return (
    <Modal title={t("pos.sell.customer.title")} onClose={controller.closeDialog}>
      <label className="pos-field">
        {t("pos.sell.customer.search")}
        <input
          className="pos-input"
          inputMode="tel"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void search()}
          // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
          autoFocus
        />
      </label>
      {results.length > 0 ? (
        <ul className="pos-sell__results">
          {results.map((cst) => (
            <li key={cst.customerId}>
              <button
                type="button"
                className="pos-sell__result"
                onClick={() => controller.applyCustomer(cst)}
              >
                <span>{cst.name}</span>
                <span className="pos-muted">{cst.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pos-muted">{t("pos.sell.customer.none")}</p>
      )}
      <fieldset className="pos-dialog__quickadd">
        <legend>{t("pos.sell.customer.quickAdd")}</legend>
        <input
          className="pos-input"
          placeholder={t("pos.sell.customer.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label={t("pos.sell.customer.name")}
        />
      </fieldset>
      {controller.state.draft.customer ? (
        <button
          type="button"
          className="pos-btn"
          onClick={() => controller.applyCustomer(undefined)}
        >
          {t("pos.sell.customer.detach")}
        </button>
      ) : null}
      <DialogActions
        onApply={() => void quickAdd()}
        applyLabel={t("pos.sell.customer.quickAdd")}
        onCancel={controller.closeDialog}
      />
    </Modal>
  );
}

function BatchDialog({
  controller,
  lineId,
}: {
  controller: SellController;
  lineId: string;
}): React.JSX.Element | null {
  const data = useSellData();
  const line = lineOf(controller, lineId);
  const [batches, setBatches] = useState<readonly AvailableBatch[]>([]);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (line) void data.loadBatches(line.variantId).then(setBatches);
  }, [data, line]);

  if (!line) return null;
  const requiredMilli = (line.qtyMilli * line.factorMilli) / 1000n;
  const opts = { asOf: data.asOf, blockExpired: data.blockExpired };

  function runFefo(): void {
    const plan = planFefo(batches, requiredMilli, opts);
    controller.applyBatchDraws(lineId, plan.draws);
  }

  function applyManual(): void {
    const parsed = Object.entries(picks)
      .map(([batchId, v]) => {
        const milli = parseQtyMilli(v);
        return milli === null ? null : { batchId, qtyMilli: milli };
      })
      .filter((p): p is { batchId: string; qtyMilli: bigint } => p !== null);
    const plan = planManual(parsed, batches, opts);
    if (!plan.ok) {
      setError(plan.reason === "expired" ? t("pos.sell.batch.expired") : t("pos.sell.qty.invalid"));
      return;
    }
    if (drawTotalMilli(plan.draws) === 0n) {
      setError(t("pos.sell.qty.invalid"));
      return;
    }
    controller.applyBatchDraws(lineId, plan.draws as readonly BatchDraw[]);
  }

  return (
    <Modal title={t("pos.sell.batch.title")} onClose={controller.closeDialog}>
      <button type="button" className="pos-btn pos-btn--primary" onClick={runFefo}>
        {t("pos.sell.batch.fefo")}
      </button>
      <table className="pos-table">
        <tbody>
          {batches.map((b) => {
            const expired = opts.blockExpired && b.expiry !== null && b.expiry < opts.asOf;
            return (
              <tr key={b.batchId}>
                <td>{b.label ?? b.batchId}</td>
                <td className="pos-muted">
                  {b.expiry
                    ? t("pos.sell.batch.expiry", { date: b.expiry })
                    : t("pos.sell.batch.noExpiry")}
                </td>
                <td className="pos-muted">
                  {t("pos.sell.batch.available", { qty: formatQtyMilli(b.availableMilli) })}
                </td>
                <td>
                  {expired ? (
                    <span className="pos-error">{t("pos.sell.batch.expired")}</span>
                  ) : (
                    <input
                      className="pos-input pos-input--sm"
                      inputMode="decimal"
                      value={picks[b.batchId] ?? ""}
                      onChange={(e) => setPicks((p) => ({ ...p, [b.batchId]: e.target.value }))}
                      aria-label={`${b.batchId} quantity`}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error ? (
        <p className="pos-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions
        onApply={applyManual}
        applyLabel={t("pos.sell.batch.manual")}
        onCancel={controller.closeDialog}
      />
    </Modal>
  );
}

function SerialDialog({
  controller,
  lineId,
}: {
  controller: SellController;
  lineId: string;
}): React.JSX.Element | null {
  const data = useSellData();
  const line = lineOf(controller, lineId);
  const [captured, setCaptured] = useState<SerialCapture[]>(line ? [...line.serials] : []);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const inCart = useMemo(() => {
    const set = new Set<string>();
    for (const l of controller.state.draft.lines) for (const s of l.serials) set.add(s.value);
    for (const s of captured) set.add(s.value);
    return set;
  }, [controller.state.draft.lines, captured]);
  if (!line) return null;
  const needed = Number(line.qtyMilli / 1000n);
  const type = line.serialType === "imei" ? "imei" : "serial";

  function add(): void {
    if (!line) return;
    const res = checkSerial(value, {
      type,
      localStatus: data.serialStatus(line.variantId, value),
      inCart,
    });
    if (!res.ok) {
      setError(
        res.reason === "invalid-format"
          ? t("pos.sell.serial.invalid", { type: type.toUpperCase() })
          : res.reason === "already-sold"
            ? t("pos.sell.serial.alreadySold")
            : t("pos.sell.serial.duplicate"),
      );
      return;
    }
    setCaptured((c) => [...c, { value: res.value, type }]);
    setValue("");
    setError("");
  }

  return (
    <Modal title={t("pos.sell.serial.title")} onClose={controller.closeDialog}>
      <p className="pos-muted">
        {t("pos.sell.serial.progress", { captured: captured.length, needed })}
      </p>
      <ul>
        {captured.map((s) => (
          <li key={s.value}>
            <code>{s.value}</code>
          </li>
        ))}
      </ul>
      <label className="pos-field">
        {t("pos.sell.serial.label")}
        <input
          className="pos-input"
          value={value}
          placeholder={t("pos.sell.serial.scanHint")}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          // biome-ignore lint/a11y/noAutofocus: capture box must take the next scan/keypress.
          autoFocus
        />
      </label>
      {error ? (
        <p className="pos-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions
        onApply={() => controller.applySerials(lineId, captured)}
        applyDisabled={captured.length < needed}
        onCancel={controller.closeDialog}
      />
    </Modal>
  );
}

function RxDialog({
  controller,
  lineId,
}: {
  controller: SellController;
  lineId: string;
}): React.JSX.Element | null {
  const [prescriber, setPrescriber] = useState("");
  const [patient, setPatient] = useState("");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(useSellData().asOf);
  const [error, setError] = useState("");

  function apply(): void {
    const res = validateRx({ prescriber, patient, reference, date });
    if (!res.ok) {
      setError(t("pos.sell.rx.required"));
      return;
    }
    controller.applyRx(lineId, res.record);
  }

  const field = (label: string, value: string, set: (v: string) => void, auto = false) => (
    <label className="pos-field">
      {label}
      <input
        className="pos-input"
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && apply()}
        // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
        autoFocus={auto}
      />
    </label>
  );

  return (
    <Modal title={t("pos.sell.rx.title")} onClose={controller.closeDialog}>
      {field(t("pos.sell.rx.prescriber"), prescriber, setPrescriber, true)}
      {field(t("pos.sell.rx.patient"), patient, setPatient)}
      {field(t("pos.sell.rx.reference"), reference, setReference)}
      {field(t("pos.sell.rx.date"), date, setDate)}
      {error ? (
        <p className="pos-error" role="alert">
          {error}
        </p>
      ) : null}
      <DialogActions onApply={apply} onCancel={controller.closeDialog} />
    </Modal>
  );
}

function HoldDialog({ controller }: { controller: SellController }): React.JSX.Element | null {
  const held = controller.heldList();
  return (
    <Modal title={t("pos.sell.hold.title")} onClose={controller.closeDialog}>
      <button
        type="button"
        className="pos-btn pos-btn--primary"
        onClick={() => controller.holdCurrent()}
      >
        {t("pos.action.holdRecall")}
      </button>
      {held.length === 0 ? (
        <p className="pos-muted">{t("pos.sell.hold.none")}</p>
      ) : (
        <ul className="pos-sell__results">
          {held.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="pos-sell__result"
                onClick={() => controller.recallHeld(h.id)}
              >
                <span>{h.label}</span>
                <span className="pos-muted">{t("pos.sell.hold.recall")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function PriceCheckDialog({
  controller,
}: {
  controller: SellController;
}): React.JSX.Element | null {
  const data = useSellData();
  const [query, setQuery] = useState("");
  const hit = useMemo(
    () => (query.trim() ? (data.index.search(query, 1)[0] ?? null) : null),
    [query, data.index],
  );
  return (
    <Modal title={t("pos.action.priceCheck")} onClose={controller.closeDialog}>
      <input
        className="pos-input"
        value={query}
        placeholder={t("pos.sell.scanPlaceholder")}
        onChange={(e) => setQuery(e.target.value)}
        // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
        autoFocus
        aria-label={t("pos.action.priceCheck")}
      />
      {hit ? (
        <p className="pos-sell__pricecheck">
          {t("pos.sell.priceChecked", {
            name: hit.variant.name,
            price: formatMinor(hit.unit.unitPriceMinor, data.currency),
          })}
        </p>
      ) : (
        <p className="pos-muted">{t("pos.sell.noResults")}</p>
      )}
    </Modal>
  );
}

function PaletteDialog({ controller }: { controller: SellController }): React.JSX.Element | null {
  const runtime = useRuntime();
  const [query, setQuery] = useState("");
  const actions = runtime.keymap.list("selling");
  const filtered = actions.filter((a) => t(a.labelKey).toLowerCase().includes(query.toLowerCase()));
  return (
    <Modal title={t("pos.action.commandPalette")} onClose={controller.closeDialog}>
      <input
        className="pos-input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // biome-ignore lint/a11y/noAutofocus: first field of a keyboard-first dialog.
        autoFocus
        aria-label={t("pos.action.commandPalette")}
      />
      <ul className="pos-sell__results">
        {filtered.map((a) => (
          <li key={a.actionId}>
            <button
              type="button"
              className="pos-sell__result"
              onClick={() => {
                controller.closeDialog();
                controller.dispatch(a.actionId);
              }}
            >
              <span>{t(a.labelKey)}</span>
              <kbd>{a.binding}</kbd>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function OverrideDialog({
  controller,
  action,
}: {
  controller: SellController;
  action: string;
}): React.JSX.Element | null {
  const [pin, setPin] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Modal title={t("pos.sell.override.title")} onClose={controller.closeDialog}>
      <p>{t("pos.sell.override.prompt", { action })}</p>
      <label className="pos-field">
        {t("pos.sell.override.pin")}
        <input
          ref={inputRef}
          className="pos-input"
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void controller.resolveOverride(pin)}
          // biome-ignore lint/a11y/noAutofocus: PIN field of a keyboard-first prompt.
          autoFocus
        />
      </label>
      <DialogActions
        onApply={() => void controller.resolveOverride(pin)}
        applyLabel={t("pos.sell.override.authorise")}
        onCancel={controller.closeDialog}
      />
    </Modal>
  );
}

/** Render whichever dialog the controller currently has open. */
export function DialogHost({
  controller,
}: {
  controller: SellController;
}): React.JSX.Element | null {
  const dialog: Dialog = controller.dialog;
  switch (dialog.kind) {
    case "none":
      return null;
    case "qty":
      return <QtyDialog controller={controller} lineId={dialog.lineId} />;
    case "price":
      return <PriceOverrideDialog controller={controller} lineId={dialog.lineId} />;
    case "lineDiscount":
      return <DiscountDialog controller={controller} scope="line" lineId={dialog.lineId} />;
    case "orderDiscount":
      return <DiscountDialog controller={controller} scope="order" />;
    case "customer":
      return <CustomerDialog controller={controller} />;
    case "batch":
      return <BatchDialog controller={controller} lineId={dialog.lineId} />;
    case "serial":
      return <SerialDialog controller={controller} lineId={dialog.lineId} />;
    case "rx":
      return <RxDialog controller={controller} lineId={dialog.lineId} />;
    case "hold":
      return <HoldDialog controller={controller} />;
    case "priceCheck":
      return <PriceCheckDialog controller={controller} />;
    case "palette":
      return <PaletteDialog controller={controller} />;
    case "override":
      return <OverrideDialog controller={controller} action={dialog.action} />;
    case "reverse":
      return <ReverseDialog controller={controller} />;
    case "return":
      return <ReturnDialog controller={controller} />;
    default:
      return null;
  }
}
