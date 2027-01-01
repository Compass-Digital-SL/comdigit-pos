"use client";

import type { ListShiftsResponse } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import Link from "next/link";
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

const REVIEWS = ["", "variance", "cards", "no_report"] as const;

/** Shifts, newest first, narrowed to those needing review (T25). */
export default function ShiftsPage() {
  const t = useTranslations("shifts");
  const [review, setReview] = useState("");
  const [locationId, setLocationId] = useState("");
  const [offset, setOffset] = useState(0);
  const terminalName = useTerminalName();
  const list = useApiQuery<ListShiftsResponse>({
    path: "/shifts",
    query: {
      limit: PAGE_SIZE,
      offset,
      ...(review ? { review } : {}),
      ...(locationId ? { locationId } : {}),
    },
  });
  const shifts = list.data?.shifts ?? [];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <div className="flex flex-wrap gap-3">
        <select
          aria-label={t("review.label")}
          value={review}
          onChange={(e) => {
            setReview(e.target.value);
            setOffset(0);
          }}
          className={SELECT_CLASS}
        >
          {REVIEWS.map((r) => (
            <option key={r} value={r}>
              {t(`review.${r || "all"}`)}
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
              <th className="px-3 py-2">{t("date")}</th>
              <th className="px-3 py-2">{t("terminal")}</th>
              <th className="px-3 py-2">{t("status")}</th>
              <th className="px-3 py-2 text-right">{t("variance")}</th>
              <th className="px-3 py-2 text-right">{t("openItems")}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {shifts.length === 0 && <TableState query={list} empty={t("empty")} colSpan={6} />}
            {shifts.map((s) => (
              <tr key={s.id} className="border-t border-border">
                <td className="whitespace-nowrap px-3 py-2">{s.businessDate}</td>
                <td className="px-3 py-2">{terminalName(s.terminalId)}</td>
                <td className="px-3 py-2">{t(`status_${s.status}`)}</td>
                <td
                  className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${
                    s.varianceFlagged ? "font-semibold text-danger" : ""
                  }`}
                >
                  {s.varianceMinor === null ? "—" : fmtMoney(s.varianceMinor, s.currency)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{s.openCardItems || "—"}</td>
                <td className="px-3 py-2 text-right">
                  <Link href={`/sales/shifts/${s.id}`} className="underline">
                    {t("view")}
                  </Link>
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
