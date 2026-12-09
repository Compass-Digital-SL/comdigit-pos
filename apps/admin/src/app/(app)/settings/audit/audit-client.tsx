"use client";

import type { AuditQueryResponse } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import { Button, Input } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Field } from "../users/users-client";

interface Filters {
  action: string;
  actorUserId: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { action: "", actorUserId: "", from: "", to: "" };

/**
 * Audit log viewer (T12): filter the append-only, tamper-evident log by actor,
 * action and date range (the API added `from`/`to` for this). Rows show the
 * impersonator alongside the actor, so a support session's actions are
 * attributable to both identities (security.md). Newest first, with cursor
 * paging.
 */
export function AuditClient() {
  const t = useTranslations("admin");
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);

  const query = toQuery(applied);
  const result = useApiQuery<AuditQueryResponse>({ path: "/audit", query });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t("audit.title")}</h1>

      <form
        className="grid gap-3 rounded-lg border border-border bg-card p-4 tablet:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(draft);
        }}
      >
        <Field label={t("audit.filter.action")}>
          <Input
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          />
        </Field>
        <Field label={t("audit.filter.actor")}>
          <Input
            value={draft.actorUserId}
            onChange={(e) => setDraft({ ...draft, actorUserId: e.target.value })}
          />
        </Field>
        <Field label={t("audit.filter.from")}>
          <Input
            type="datetime-local"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </Field>
        <Field label={t("audit.filter.to")}>
          <Input
            type="datetime-local"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </Field>
        <div className="flex items-end gap-2 tablet:col-span-4">
          <Button type="submit">{t("audit.filter.apply")}</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft(EMPTY);
              setApplied(EMPTY);
            }}
          >
            {t("audit.filter.clear")}
          </Button>
        </div>
      </form>

      {result.isLoading ? (
        <p className="text-muted-foreground">{t("loading")}</p>
      ) : (result.data?.entries.length ?? 0) === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-muted-foreground">
          {t("audit.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full min-w-[48rem] border-collapse text-sm">
            <thead className="bg-muted text-left text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("audit.col.time")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("audit.col.action")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("audit.col.actor")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("audit.col.impersonator")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("audit.col.entity")}
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data?.entries.map((entry) => (
                <tr key={entry.id} className="border-t border-border">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {new Date(entry.occurredAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{entry.action}</td>
                  <td className="px-3 py-2 font-mono text-xs">{entry.actorUserId ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs">{entry.impersonatorUserId ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {entry.entityType
                      ? `${entry.entityType}${entry.entityId ? `:${entry.entityId}` : ""}`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Build the audit query, dropping empty fields and converting local times to ISO. */
function toQuery(filters: Filters): Record<string, string> {
  const query: Record<string, string> = {};
  if (filters.action) query.action = filters.action;
  if (filters.actorUserId) query.actorUserId = filters.actorUserId;
  const from = toIso(filters.from);
  const to = toIso(filters.to);
  if (from) query.from = from;
  if (to) query.to = to;
  return query;
}

/** A local datetime-local value → ISO 8601, or null when empty/unparseable. */
function toIso(local: string): string | null {
  if (!local) return null;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
