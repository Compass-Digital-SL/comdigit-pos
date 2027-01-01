/**
 * Presentational pieces of the selling screen (T22): the always-focused
 * scan/search box, the (virtualised) cart, the totals panel and the shortcut
 * hints. They read the controller and the data seam; all behaviour lives in
 * {@link ./use-sell-controller}.
 */

import { t } from "@comdigit/i18n";
import { useVirtualizer } from "@tanstack/react-virtual";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { useRuntime } from "../app/runtime-context.js";
import type { IndexMatch } from "../scanner/product-index.js";
import { formatMinor, formatQtyMilli } from "./format.js";
import { useSellData } from "./sell-context.js";
import type { SellController } from "./use-sell-controller.js";

/** Render all rows plainly below this count; virtualise above it (long carts). */
const VIRTUALIZE_THRESHOLD = 40;

export function ScanBox({
  controller,
  inputRef,
}: {
  controller: SellController;
  inputRef: RefObject<HTMLInputElement | null>;
}): React.JSX.Element {
  const data = useSellData();
  const [value, setValue] = useState("");
  const [highlight, setHighlight] = useState(0);

  const results = useMemo<IndexMatch[]>(
    () => (value.trim() === "" ? [] : data.index.search(value, 8)),
    [value, data.index],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the highlight whenever the result set changes.
  useEffect(() => setHighlight(0), [results]);

  function reset(): void {
    setValue("");
    setHighlight(0);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Enter") {
      event.preventDefault();
      const chosen = results[highlight];
      if (chosen) void controller.pickResult(chosen);
      else void controller.submitScan(value);
      reset();
      return;
    }
    if (results.length > 0 && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setHighlight((h) => {
        const next = event.key === "ArrowDown" ? h + 1 : h - 1;
        return (next + results.length) % results.length;
      });
      return;
    }
    if (event.key === "Escape" && value !== "") {
      event.preventDefault();
      reset();
    }
  }

  const pending = controller.pendingQtyMilli;

  return (
    <div className="pos-sell__scan">
      <div className="pos-sell__scanrow">
        {pending !== null ? (
          <span className="pos-sell__pendingqty">×{formatQtyMilli(pending)}</span>
        ) : null}
        <input
          ref={inputRef}
          type="text"
          className="pos-input pos-sell__scaninput"
          placeholder={t("pos.sell.scanPlaceholder")}
          aria-label={t("pos.sell.scanPlaceholder")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          autoComplete="off"
          // biome-ignore lint/a11y/noAutofocus: the scan box must always hold focus on the selling screen.
          autoFocus
        />
      </div>
      {results.length > 0 ? (
        <div className="pos-sell__results" role="listbox" aria-label={t("pos.sell.searchHint")}>
          {results.map((hit, i) => (
            <button
              key={`${hit.variant.variantId}:${hit.unit.unitId}`}
              type="button"
              role="option"
              aria-selected={i === highlight}
              className={i === highlight ? "pos-sell__result is-active" : "pos-sell__result"}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => {
                void controller.pickResult(hit);
                reset();
                inputRef.current?.focus();
              }}
            >
              <span>{hit.variant.name}</span>
              <span className="pos-muted">
                {formatMinor(hit.unit.unitPriceMinor, data.currency)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function CartView({ controller }: { controller: SellController }): React.JSX.Element {
  const data = useSellData();
  const { draft, selectedLineId } = controller.state;
  const totalsByLine = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const l of controller.totals?.lines ?? []) if (l.lineId) map.set(l.lineId, l.gross.minor);
    return map;
  }, [controller.totals]);

  if (draft.lines.length === 0) {
    return <p className="pos-muted pos-sell__empty">{t("pos.sell.empty")}</p>;
  }

  const row = (lineId: string) => {
    const line = draft.lines.find((l) => l.lineId === lineId);
    if (!line) return null;
    const overridden = line.priceOverrideMinor !== undefined;
    const unitMinor = line.priceOverrideMinor ?? line.basePriceMinor;
    const grossMinor = totalsByLine.get(line.lineId);
    const serialsNeeded = line.serialType !== "none" ? Number(line.qtyMilli / 1000n) : 0;
    return (
      <button
        type="button"
        className={line.lineId === selectedLineId ? "pos-sell__line is-selected" : "pos-sell__line"}
        aria-current={line.lineId === selectedLineId}
        onClick={() => controller.store.select(line.lineId)}
        data-testid="cart-line"
      >
        <span className="pos-sell__linename">
          {line.name}
          {line.rxOnly ? <span className="pos-badge pos-badge--rx">Rx</span> : null}
          {line.mrpMinor !== null ? (
            <span className="pos-badge">
              {t("pos.sell.mrp", { amount: formatMinor(line.mrpMinor, data.currency) })}
            </span>
          ) : null}
          {serialsNeeded > 0 ? (
            <span className="pos-badge">
              {t("pos.sell.serial.progress", {
                captured: line.serials.length,
                needed: serialsNeeded,
              })}
            </span>
          ) : null}
          {line.batchTracked && line.batch.length > 0 ? (
            <span className="pos-badge">{line.batch.map((b) => b.batchId).join(", ")}</span>
          ) : null}
        </span>
        <span className="pos-sell__lineqty">
          {formatQtyMilli(line.qtyMilli)} {line.unitLabel}
        </span>
        <span className={overridden ? "pos-sell__lineprice is-overridden" : "pos-sell__lineprice"}>
          {formatMinor(unitMinor, data.currency)}
          {overridden ? <span className="pos-muted"> ({t("pos.sell.overridden")})</span> : null}
        </span>
        <span className="pos-sell__linetotal">
          {grossMinor !== undefined ? formatMinor(Number(grossMinor), data.currency) : "—"}
        </span>
      </button>
    );
  };

  if (draft.lines.length <= VIRTUALIZE_THRESHOLD) {
    return (
      <ul className="pos-sell__cart">
        {draft.lines.map((l) => (
          <li key={l.lineId}>{row(l.lineId)}</li>
        ))}
      </ul>
    );
  }
  return <VirtualCart lines={draft.lines.map((l) => l.lineId)} renderRow={row} />;
}

function VirtualCart({
  lines,
  renderRow,
}: {
  lines: readonly string[];
  renderRow: (lineId: string) => React.ReactNode;
}): React.JSX.Element {
  const parentRef = useRef<HTMLUListElement>(null);
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 44,
    overscan: 8,
  });
  return (
    <ul ref={parentRef} className="pos-sell__cart pos-sell__cart--virtual">
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((vi) => (
          <li
            key={lines[vi.index]}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${vi.start}px)`,
            }}
          >
            {renderRow(lines[vi.index] as string)}
          </li>
        ))}
      </div>
    </ul>
  );
}

export function TotalsPanel({ controller }: { controller: SellController }): React.JSX.Element {
  const data = useSellData();
  const totals = controller.totals;
  const draft = controller.state.draft;
  const c = data.currency;
  const openShift = controller.shift.state.open;

  return (
    <aside className="pos-sell__totals" aria-label={t("pos.sell.total")}>
      {controller.totalsError ? (
        <p className="pos-error" role="alert">
          {controller.totalsError}
        </p>
      ) : null}
      {draft.customer ? (
        <div className="pos-sell__customer">
          <strong>{draft.customer.name}</strong>
          {draft.customer.availableCreditMinor !== undefined ? (
            <div className="pos-muted">
              {t("pos.sell.customer.credit", {
                amount: formatMinor(draft.customer.availableCreditMinor, c),
              })}
            </div>
          ) : null}
        </div>
      ) : null}
      {totals ? (
        <dl className="pos-sell__totalsgrid">
          <Row
            label={t("pos.sell.subtotal")}
            value={formatMinor(Number(totals.subtotal.minor), c)}
          />
          {totals.lineDiscountTotal.minor !== 0n ? (
            <Row
              label={t("pos.sell.lineDiscounts")}
              value={`−${formatMinor(Number(totals.lineDiscountTotal.minor), c)}`}
            />
          ) : null}
          {totals.orderDiscountTotal.minor !== 0n ? (
            <Row
              label={t("pos.sell.orderDiscount")}
              value={`−${formatMinor(Number(totals.orderDiscountTotal.minor), c)}`}
            />
          ) : null}
          <Row label={t("pos.sell.net")} value={formatMinor(Number(totals.net.minor), c)} />
          <Row label={t("pos.sell.tax")} value={formatMinor(Number(totals.taxTotal.minor), c)} />
          <Row
            label={t("pos.sell.total")}
            value={formatMinor(Number(totals.payable.minor), c)}
            strong
            testId="grand-total"
          />
          {totals.loyaltyPoints > 0n ? (
            <Row
              label=""
              value={t("pos.sell.loyaltyPreview", { points: String(totals.loyaltyPoints) })}
              muted
            />
          ) : null}
        </dl>
      ) : null}
      <div className="pos-muted pos-sell__count">
        {t("pos.sell.items", { count: draft.lines.length })}
      </div>
      <button type="button" className="pos-btn" onClick={controller.shift.openMenu}>
        {openShift
          ? t("pos.shift.status.open", { date: openShift.businessDate })
          : t("pos.shift.status.none")}
      </button>
    </aside>
  );
}

function Row({
  label,
  value,
  strong,
  muted,
  testId,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  testId?: string;
}): React.JSX.Element {
  return (
    <>
      <dt className={muted ? "pos-muted" : undefined}>{label}</dt>
      <dd
        className={strong ? "pos-sell__grand" : muted ? "pos-muted" : undefined}
        data-testid={testId}
      >
        {value}
      </dd>
    </>
  );
}

export function ShortcutHints(): React.JSX.Element {
  const runtime = useRuntime();
  // A curated subset of the most-used selling keys (the full map is on F1).
  const show = new Set([
    "customer.attach",
    "cart.changeQty",
    "line.priceOverride",
    "line.discount",
    "sale.hold",
    "sale.priceCheck",
    "line.void",
    "order.discount",
    "shift.menu",
    "sale.pay",
  ]);
  const hints = runtime.keymap.list("selling").filter((b) => show.has(b.actionId));
  return (
    <div className="pos-sell__hints">
      {hints.map((b) => (
        <span key={b.actionId} className="pos-sell__hint">
          <kbd>{b.binding}</kbd> {t(b.labelKey)}
        </span>
      ))}
    </div>
  );
}
