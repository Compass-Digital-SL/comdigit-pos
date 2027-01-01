"use client";

import type { ListTerminalsResponse } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import { Button, formatMinorUnits } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { problemMessage } from "../../../../lib/problem";

export const PAGE_SIZE = 50;

/** `LKR 1,250.00` from integer minor units. */
export function fmtMoney(minor: number, currency: string): string {
  return `${currency} ${formatMinorUnits(minor).replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",")}`;
}

/** Terminal id → name; the id's start when it is unknown or not readable. */
export function useTerminalName(): (id: string) => string {
  const { data } = useApiQuery<ListTerminalsResponse>({ path: "/tenancy/terminals" });
  return (id) => data?.terminals.find((x) => x.id === id)?.name ?? id.slice(0, 8);
}

/** One full-width row for a table that is loading, failed or empty. */
export function TableState({
  query,
  empty,
  colSpan,
}: {
  query: { isPending: boolean; error: Error | null };
  empty: string;
  colSpan: number;
}) {
  const t = useTranslations();
  const message = query.isPending
    ? t("inventory.common.loading")
    : query.error
      ? problemMessage(query.error, t("admin.error.generic"))
      : empty;
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="px-3 py-4 text-muted-foreground"
        role={query.error ? "alert" : undefined}
      >
        {message}
      </td>
    </tr>
  );
}

export function Pager({
  offset,
  total,
  onChange,
}: {
  offset: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  const t = useTranslations("shifts");
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="flex items-center justify-end gap-3 text-sm">
      <span>
        {t("range", { from: offset + 1, to: Math.min(offset + PAGE_SIZE, total), total })}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - PAGE_SIZE))}
      >
        {t("previous")}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={offset + PAGE_SIZE >= total}
        onClick={() => onChange(offset + PAGE_SIZE)}
      >
        {t("next")}
      </Button>
    </div>
  );
}

export const SELECT_CLASS =
  "h-10 rounded-md border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
