"use client";

import { CashMovementKind, type ListCashMovementsResponse } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LocationSelect } from "../../inventory/_components/shared";
import {
  fmtMoney,
  PAGE_SIZE,
  Pager,
  SELECT_CLASS,
  TableState,
  useTerminalName,
} from "../_components/shared";

export const dynamic = "force-dynamic";

/** The cash ledger. Opens on no-sales, the loss-prevention list (T25). */
export default function CashMovementsPage() {
  const t = useTranslations("shifts");
  const [kind, setKind] = useState("no_sale");
  const [locationId, setLocationId] = useState("");
  const [offset, setOffset] = useState(0);
  const terminalName = useTerminalName();
  const list = useApiQuery<ListCashMovementsResponse>({
    path: "/shifts/cash-movements",
    query: {
      limit: PAGE_SIZE,
      offset,
      ...(kind ? { kind } : {}),
      ...(locationId ? { locationId } : {}),
    },
  });
  const movements = list.data?.movements ?? [];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("cash.title")}</h1>
      <div className="flex flex-wrap gap-3">
        <select
          aria-label={t("kind")}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            setOffset(0);
          }}
          className={SELECT_CLASS}
        >
          <option value="">{t("allKinds")}</option>
          {CashMovementKind.options.map((k) => (
            <option key={k} value={k}>
              {t(`kinds.${k}`)}
            </option>
          ))}
        </select>
        <LocationSelect
          includeAll
          value={locationId}
          onChange={(id) => {
            setLocationId(id);
            setOffset(0);
          }}
        />
      </div>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2">{t("time")}</th>
              <th className="px-3 py-2">{t("terminal")}</th>
              <th className="px-3 py-2">{t("kind")}</th>
              <th className="px-3 py-2 text-right">{t("amount")}</th>
              <th className="px-3 py-2">{t("staff")}</th>
              <th className="px-3 py-2">{t("approvedBy")}</th>
            </tr>
          </thead>
          <tbody>
            {movements.length === 0 && (
              <TableState query={list} empty={t("noMovements")} colSpan={6} />
            )}
            {movements.map((m) => (
              <tr key={m.id} className="border-t border-border">
                <td className="whitespace-nowrap px-3 py-2">
                  {new Date(m.occurredAt).toLocaleString()}
                </td>
                <td className="px-3 py-2">{terminalName(m.terminalId)}</td>
                <td className="px-3 py-2">
                  {t(`kinds.${m.kind}`)}
                  {m.reason ? <div className="text-muted-foreground">{m.reason}</div> : null}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                  {m.kind === "no_sale" ? "—" : fmtMoney(m.amountMinor, m.currency)}
                </td>
                <td className="px-3 py-2">{m.actorId ?? "—"}</td>
                <td className="px-3 py-2">
                  {m.authorised ? (
                    (m.authorisedBy ?? "—")
                  ) : (
                    <span className="font-semibold text-danger">{t("unauthorised")}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={list.data?.total ?? 0} onChange={setOffset} />
    </div>
  );
}
