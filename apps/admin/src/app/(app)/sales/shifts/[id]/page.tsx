"use client";

import type {
  CardItemResponse,
  CardMatchResolution,
  CardSettlement,
  CardSettlementItem,
  ShiftDetail,
  ShiftResponse,
} from "@comdigit/contracts";
import { useApiClient, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  useToast,
} from "@comdigit/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { useCapabilities } from "../../../../../lib/capabilities";
import { problemMessage } from "../../../../../lib/problem";
import { fmtMoney, useTerminalName } from "../../_components/shared";

export const dynamic = "force-dynamic";

/** One shift: its X or Z report (printable), the count and the card settlement (T25). */
export default function ShiftPage() {
  const t = useTranslations();
  const { id } = useParams<{ id: string }>();
  const query = useApiQuery<ShiftResponse>({ path: `/shifts/${id}` });
  const shift = query.data?.shift;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/sales/shifts" className="text-sm underline">
          {t("shifts.back")}
        </Link>
        {shift ? (
          <Button type="button" onClick={() => window.print()}>
            {t("pos.shift.report.print")}
          </Button>
        ) : null}
      </div>
      {query.isPending ? <p>{t("inventory.common.loading")}</p> : null}
      {query.error ? (
        <p role="alert" className="text-danger">
          {problemMessage(query.error, t("admin.error.generic"))}
        </p>
      ) : null}
      {shift ? (
        <>
          <Report shift={shift} />
          <Settlement shift={shift} />
        </>
      ) : null}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className="border-b border-border">
      <th scope="row" className={`py-1 pr-3 text-left ${strong ? "font-semibold" : "font-normal"}`}>
        {label}
      </th>
      <td
        className={`whitespace-nowrap py-1 text-right tabular-nums ${strong ? "font-semibold" : ""}`}
      >
        {value}
      </td>
    </tr>
  );
}

const TENDER_KEY = {
  cash: "payCash",
  card: "payCard",
  qr: "payQr",
  bank: "payBank",
  account: "payOnAccount",
  loyalty: "payLoyalty",
} as const;

/** The report element is all that prints (globals.css, `data-print`). */
function Report({ shift }: { shift: ShiftDetail }) {
  const t = useTranslations();
  const r = (key: string): string => t(`pos.shift.report.${key}`);
  const terminalName = useTerminalName();
  const { report, counts } = shift;
  const { cash } = report;
  const money = (minor: number): string => fmtMoney(minor, shift.currency);
  const tender = (kind: keyof typeof TENDER_KEY): string => t(`pos.action.${TENDER_KEY[kind]}`);
  const time = (iso: string): string => new Date(iso).toLocaleString();
  return (
    <section data-print className="space-y-4" aria-labelledby="report-title">
      <div>
        <h1 id="report-title" className="text-xl font-semibold">
          {r(shift.status === "closed" ? "z" : "x")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("pos.shift.report.header", {
            terminal: terminalName(shift.terminalId),
            date: shift.businessDate,
          })}
          <br />
          {t("pos.shift.report.opened", { time: time(shift.openedAt), staff: shift.openedBy })}
          {shift.closedAt ? (
            <>
              <br />
              {t("pos.shift.report.closed", {
                time: time(shift.closedAt),
                staff: shift.closedBy ?? "—",
              })}
            </>
          ) : null}
        </p>
        {shift.flags.length > 0 ? (
          <p className="text-sm text-danger">
            {t("shifts.flags", { flags: shift.flags.map((f) => t(`shifts.flag.${f}`)).join(", ") })}
          </p>
        ) : null}
        {shift.lateCashMinor !== 0 ? (
          <p className="text-sm text-danger">
            {t("shifts.lateCash", { amount: money(shift.lateCashMinor) })}
          </p>
        ) : null}
      </div>
      <div className="grid gap-6 tablet:grid-cols-2">
        <table className="w-full self-start text-sm">
          <tbody>
            <Row label={r("sales")} value={String(report.salesCount)} />
            <Row label={r("gross")} value={money(report.grossMinor)} strong />
            <Row label={t("pos.sell.net")} value={money(report.netMinor)} />
            <Row label={t("pos.sell.tax")} value={money(report.taxMinor)} />
            <Row label={r("discounts")} value={money(report.discountMinor)} />
            <Row label={r("rounding")} value={money(report.cashRoundingMinor)} />
            {report.tenders.map((x) => (
              <Row
                key={`t-${x.kind}`}
                label={`${tender(x.kind)} × ${x.count}`}
                value={money(x.amountMinor)}
              />
            ))}
            <Row
              label={`${r("returns")} × ${report.returnsCount}`}
              value={money(report.returnsMinor)}
            />
            <Row
              label={`${r("reversals")} × ${report.reversalsCount}`}
              value={money(report.reversalsMinor)}
            />
            {report.refundTenders.map((x) => (
              <Row
                key={`r-${x.kind}`}
                label={t("pos.shift.report.refundedBy", { tender: tender(x.kind), count: x.count })}
                value={money(x.amountMinor)}
              />
            ))}
            {shift.status === "closed" ? (
              <Row label={r("voids")} value={String(report.voidsCount)} />
            ) : null}
            <Row label={r("noSales")} value={String(report.noSaleCount)} />
          </tbody>
        </table>
        <table className="w-full self-start text-sm">
          <tbody>
            <Row label={r("float")} value={money(cash.floatMinor)} />
            <Row label={r("cashSales")} value={money(cash.salesMinor)} />
            <Row label={r("change")} value={money(-cash.changeMinor)} />
            <Row label={r("cashRefunds")} value={money(-cash.refundsMinor)} />
            <Row label={r("paidIn")} value={money(cash.paidInMinor)} />
            <Row label={r("paidOut")} value={money(-cash.paidOutMinor)} />
            <Row label={r("expected")} value={money(cash.expectedMinor)} strong />
            {shift.countedMinor !== null && shift.varianceMinor !== null ? (
              <>
                <Row label={r("counted")} value={money(shift.countedMinor)} />
                <Row label={r("variance")} value={money(shift.varianceMinor)} strong />
              </>
            ) : null}
            {counts.map((c) => (
              <Row
                key={c.denominationMinor}
                label={`${t("shifts.count")}: ${money(c.denominationMinor)}`}
                value={`× ${c.quantity}`}
              />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Settlement({ shift }: { shift: ShiftDetail }) {
  const t = useTranslations("shifts");
  const [resolving, setResolving] = useState<CardSettlementItem | null>(null);
  const mayResolve = useCapabilities().can("cash.reconcile");
  if (shift.status === "open") return null;
  const { settlement, currency } = shift;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("settlement")}</h2>
      {settlement ? (
        <>
          <SettlementTotals settlement={settlement} currency={currency} />
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="px-3 py-2">{t("status")}</th>
                  <th className="px-3 py-2">{t("approvalCode")}</th>
                  <th className="px-3 py-2 text-right">{t("posAmount")}</th>
                  <th className="px-3 py-2 text-right">{t("bankAmount")}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {settlement.items.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    currency={currency}
                    onResolve={mayResolve ? () => setResolving(item) : null}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground">{t("noSettlement")}</p>
      )}
      {resolving ? <ResolveDialog item={resolving} onClose={() => setResolving(null)} /> : null}
    </section>
  );
}

function SettlementTotals({
  settlement,
  currency,
}: {
  settlement: CardSettlement;
  currency: string;
}) {
  const t = useTranslations("shifts");
  const totals = [
    { label: t("posTotal"), minor: settlement.posTotalMinor },
    { label: t("bankTotal"), minor: settlement.bankTotalMinor },
    { label: t("bankReported"), minor: settlement.reportedMinor },
  ];
  return (
    <dl className="grid gap-3 text-sm tablet:grid-cols-3">
      {totals.map(({ label, minor }) => (
        <div key={label} className="flex justify-between gap-3 tablet:block">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{fmtMoney(minor, currency)}</dd>
        </div>
      ))}
    </dl>
  );
}

function ItemRow({
  item,
  currency,
  onResolve,
}: {
  item: CardSettlementItem;
  currency: string;
  onResolve: (() => void) | null;
}) {
  const t = useTranslations("shifts");
  const money = (minor: number | null): string =>
    minor === null ? "—" : fmtMoney(minor, currency);
  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2">{t(`match.${item.status}`)}</td>
      <td className="whitespace-nowrap px-3 py-2">
        {item.approvalCode ?? "—"}
        {item.last4 ? <span className="text-muted-foreground"> •••• {item.last4}</span> : null}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {money(item.posAmountMinor)}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {money(item.bankAmountMinor)}
      </td>
      <td className="px-3 py-2 text-right">
        {item.resolution ? (
          <span title={item.resolutionNote ?? undefined}>{t(`resolution.${item.resolution}`)}</span>
        ) : item.status !== "matched" && onResolve ? (
          <Button type="button" variant="outline" size="sm" onClick={onResolve}>
            {t("resolve")}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function ResolveDialog({ item, onClose }: { item: CardSettlementItem; onClose: () => void }) {
  const t = useTranslations();
  const client = useApiClient();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const choices: readonly CardMatchResolution[] =
    item.status === "uncertain" ? ["approved", "voided"] : ["explained"];
  const [resolution, setResolution] = useState(choices[0] as CardMatchResolution);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await client.request<CardItemResponse>("POST", `/shifts/card-items/${item.id}/resolve`, {
        body: { resolution, note: note.trim() },
      });
      toast({ variant: "success", description: t("shifts.resolved") });
      await queryClient.invalidateQueries();
      onClose();
    } catch (err) {
      toast({ variant: "danger", description: problemMessage(err, t("admin.error.generic")) });
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("shifts.resolve_title", { code: item.approvalCode ?? "—" })}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {choices.length > 1 ? (
            <fieldset className="space-y-2">
              {choices.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="resolution"
                    checked={resolution === c}
                    onChange={() => setResolution(c)}
                  />
                  {t(`shifts.resolution.${c}`)}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="resolve-note">{t("shifts.resolve_note")}</Label>
            <Input
              id="resolve-note"
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy || note.trim().length < 3}>
            {t("shifts.resolve")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
