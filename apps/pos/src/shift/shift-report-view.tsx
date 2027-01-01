import type { ShiftReport } from "@comdigit/core";
import { t } from "@comdigit/i18n";
import { formatMinor } from "../sell/format.js";
import type { ClosedShift, OpenShift } from "./shift-store.js";

/** Tender names, shared with the pay screen. */
const TENDER_LABEL = {
  cash: "pos.action.payCash",
  card: "pos.action.payCard",
  qr: "pos.action.payQr",
  bank: "pos.action.payBank",
  account: "pos.action.payOnAccount",
  loyalty: "pos.action.payLoyalty",
} as const;

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className={strong ? "pos-report__strong" : undefined}>
      <th scope="row">{label}</th>
      <td>{value}</td>
    </tr>
  );
}

/** An X or Z report. Printing (or saving as PDF) prints only this element. */
export function ShiftReportView({
  shift,
  report,
  closed,
  terminalCode,
}: {
  shift: OpenShift;
  report: ShiftReport;
  /** Present on a Z: adds the count and the variance. */
  closed?: ClosedShift;
  terminalCode: string;
}): React.JSX.Element {
  const money = (minor: bigint): string => formatMinor(Number(minor), report.currency);
  const time = (iso: string): string => new Date(iso).toLocaleString();
  const { cash } = report;
  const title = t(closed ? "pos.shift.report.z" : "pos.shift.report.x");
  return (
    <section className="pos-report" aria-label={title} data-testid="shift-report">
      <h3>{title}</h3>
      <p className="pos-muted">
        {t("pos.shift.report.header", { terminal: terminalCode, date: shift.businessDate })}
        <br />
        {t("pos.shift.report.opened", { time: time(shift.openedAt), staff: shift.openedBy })}
        {closed ? (
          <>
            <br />
            {t("pos.shift.report.closed", { time: time(closed.closedAt), staff: closed.closedBy })}
          </>
        ) : null}
      </p>
      <table>
        <tbody>
          <Row label={t("pos.shift.report.sales")} value={String(report.salesCount)} />
          <Row label={t("pos.shift.report.gross")} value={money(report.grossMinor)} strong />
          <Row label={t("pos.sell.net")} value={money(report.netMinor)} />
          <Row label={t("pos.sell.tax")} value={money(report.taxMinor)} />
          <Row label={t("pos.shift.report.discounts")} value={money(report.discountMinor)} />
          <Row label={t("pos.shift.report.rounding")} value={money(report.cashRoundingMinor)} />
          {report.tenders.map((x) => (
            <Row
              key={`t-${x.kind}`}
              label={`${t(TENDER_LABEL[x.kind])} × ${x.count}`}
              value={money(x.amountMinor)}
            />
          ))}
          <Row
            label={`${t("pos.shift.report.returns")} × ${report.returnsCount}`}
            value={money(report.returnsMinor)}
          />
          <Row
            label={`${t("pos.shift.report.reversals")} × ${report.reversalsCount}`}
            value={money(report.reversalsMinor)}
          />
          {report.refundTenders.map((x) => (
            <Row
              key={`r-${x.kind}`}
              label={t("pos.shift.report.refundedBy", {
                tender: t(TENDER_LABEL[x.kind]),
                count: x.count,
              })}
              value={money(x.amountMinor)}
            />
          ))}
          <Row label={t("pos.shift.report.voids")} value={String(report.voidsCount)} />
          <Row label={t("pos.shift.report.noSales")} value={String(report.noSaleCount)} />
        </tbody>
        <tbody>
          <Row label={t("pos.shift.report.float")} value={money(cash.floatMinor)} />
          <Row label={t("pos.shift.report.cashSales")} value={money(cash.salesMinor)} />
          <Row label={t("pos.shift.report.change")} value={money(-cash.changeMinor)} />
          <Row label={t("pos.shift.report.cashRefunds")} value={money(-cash.refundsMinor)} />
          <Row label={t("pos.shift.report.paidIn")} value={money(cash.paidInMinor)} />
          <Row label={t("pos.shift.report.paidOut")} value={money(-cash.paidOutMinor)} />
          <Row label={t("pos.shift.report.expected")} value={money(cash.expectedMinor)} strong />
          {closed ? (
            <>
              <Row label={t("pos.shift.report.counted")} value={money(closed.countedMinor)} />
              <Row
                label={t("pos.shift.report.variance")}
                value={money(closed.varianceMinor)}
                strong
              />
            </>
          ) : null}
        </tbody>
      </table>
    </section>
  );
}
