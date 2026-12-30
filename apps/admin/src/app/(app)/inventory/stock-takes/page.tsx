"use client";

import type { StockCount, StockCountLine } from "@comdigit/contracts";
import { useApiClient, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import {
  Button,
  CameraScanner,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  useToast,
} from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";
import { problemMessage } from "../../../../lib/problem";
import { fmtQty, LocationSelect, useVariantResolver } from "../_components/shared";

export const dynamic = "force-dynamic";

export default function StockTakesPage() {
  const t = useTranslations();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useApiQuery<{ counts: StockCount[]; total: number }>({
    path: "/inventory/stock-counts",
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t("inventory.stock.title")}</h1>
        <Button type="button" onClick={() => setCreating(true)}>
          {t("inventory.stock.new")}
        </Button>
      </div>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2">{t("inventory.transfers.reference")}</th>
              <th className="px-3 py-2">{t("inventory.stock.scopeLabel")}</th>
              <th className="px-3 py-2">{t("inventory.stock.status")}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {list.data?.counts.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-muted-foreground">
                  {t("inventory.common.empty")}
                </td>
              </tr>
            )}
            {list.data?.counts.map((c) => (
              <tr key={c.id} className="border-t border-border">
                <td className="px-3 py-2">{c.reference ?? c.id.slice(0, 8)}</td>
                <td className="px-3 py-2">{c.scope}</td>
                <td className="px-3 py-2">{c.status}</td>
                <td className="px-3 py-2 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => setOpen(c.id)}>
                    {t("inventory.stock.count")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && <CreateCount onClose={() => setCreating(false)} />}
      {open && <CountDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CreateCount({ onClose }: { onClose: () => void }) {
  const t = useTranslations();
  const client = useApiClient();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [location, setLocation] = useState("");
  const [scope, setScope] = useState<"full" | "category" | "brand">("full");
  const [scopeRef, setScopeRef] = useState("");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      await client.request("POST", "/inventory/stock-counts", {
        body: {
          locationId: location,
          scope,
          ...(scope !== "full" ? { scopeRef } : {}),
          reference: reference || undefined,
        },
      });
      toast({ description: t("inventory.stock.created") });
      await qc.invalidateQueries();
      onClose();
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("inventory.stock.new")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-col gap-1">
            <Label>{t("inventory.common.location")}</Label>
            <LocationSelect value={location} onChange={setLocation} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="scope">{t("inventory.stock.scopeLabel")}</Label>
            <select
              id="scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
              className="h-10 rounded-md border border-border bg-background px-3 text-sm"
            >
              <option value="full">{t("inventory.stock.scope.full")}</option>
              <option value="category">{t("inventory.stock.scope.category")}</option>
              <option value="brand">{t("inventory.stock.scope.brand")}</option>
            </select>
          </div>
          {scope !== "full" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="scopeRef">
                {scope === "category"
                  ? t("inventory.stock.scope.category")
                  : t("inventory.stock.scope.brand")}
              </Label>
              <Input id="scopeRef" value={scopeRef} onChange={(e) => setScopeRef(e.target.value)} />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="cref">{t("inventory.transfers.reference")}</Label>
            <Input id="cref" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("inventory.common.cancel")}
            </Button>
            <Button type="button" onClick={create} disabled={busy || !location}>
              {t("inventory.stock.create")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface Tally {
  code: string;
  /** Once resolved, the caller's whole count for the product, earlier submissions included. */
  count: number;
  variantId?: string;
  label?: string;
  unresolved?: boolean;
}

function CountDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations();
  const client = useApiClient();
  const qc = useQueryClient();
  const { toast } = useToast();
  const resolve = useVariantResolver();
  const detail = useApiQuery<{ count: StockCount; lines: StockCountLine[] }>({
    path: "/inventory/stock-counts/{id}",
    params: { id },
  });
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const [zeroRest, setZeroRest] = useState(false);
  const resolving = useRef<Set<string>>(new Set());
  // A second barcode for a product already in the tally counts on that row.
  const aliases = useRef<Map<string, string>>(new Map());
  const linesRef = useRef<StockCountLine[]>([]);
  linesRef.current = detail.data?.lines ?? [];

  // One scan = +1, applied to a local tally keyed by the raw code. The barcode →
  // variant resolution happens in the background (cached), so the scan path itself
  // is O(1) and never blocks on the network (acceptance: ≤ 300 ms per scan).
  const onScan = useCallback(
    (code: string) => {
      const row = aliases.current.get(code) ?? code;
      setTallies((prev) => {
        const existing = prev[row];
        return {
          ...prev,
          [row]: existing
            ? { ...existing, count: existing.count + 1 }
            : { code: row, count: 1, unresolved: true },
        };
      });
      if (resolving.current.has(code)) return;
      resolving.current.add(code);
      void resolve(code)
        .then((r) => {
          setTallies((prev) => {
            const cur = prev[code];
            if (!cur) return prev;
            if (!r) {
              return {
                ...prev,
                [code]: { ...cur, label: t("inventory.stock.notFound", { code }) },
              };
            }
            const same = Object.values(prev).find((tl) => tl.variantId === r.variantId);
            if (same) {
              aliases.current.set(code, same.code);
              const { [code]: _merged, ...rest } = prev;
              return { ...rest, [same.code]: { ...same, count: same.count + cur.count } };
            }
            // A submission replaces the caller's earlier one, so carry that count over.
            const mine = linesRef.current.find((l) => l.variantId === r.variantId)?.myQtyMilli ?? 0;
            return {
              ...prev,
              [code]: {
                code,
                count: cur.count + mine / 1000,
                variantId: r.variantId,
                label: `${r.name} (${r.sku})`,
              },
            };
          });
        })
        // Look it up again on the next scan.
        .catch(() => resolving.current.delete(code));
    },
    [resolve, t],
  );

  /** Drop rows, so that the next scan of their codes starts afresh. */
  function forget(codes: string[]) {
    for (const code of codes) resolving.current.delete(code);
    for (const [code, row] of aliases.current) {
      if (!codes.includes(row)) continue;
      aliases.current.delete(code);
      resolving.current.delete(code);
    }
  }

  function removeRow(code: string) {
    forget([code]);
    setTallies(({ [code]: _removed, ...rest }) => rest);
  }

  function setCount(code: string, count: number) {
    setTallies((prev) => ({
      ...prev,
      [code]: { ...(prev[code] as Tally), count: Math.max(0, count) },
    }));
  }

  async function action(verb: string, body?: unknown, okKey?: string): Promise<boolean> {
    setBusy(true);
    try {
      await client.request("POST", `/inventory/stock-counts/${id}/${verb}`, body ? { body } : {});
      if (okKey) toast({ description: t(okKey) });
      await qc.invalidateQueries();
      await detail.refetch();
      return true;
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const sent = Object.values(tallies).filter((tl) => tl.variantId);
    if (sent.length === 0) return;
    const entries = sent.map((tl) => ({
      variantId: tl.variantId as string,
      qtyMilli: Math.round(tl.count * 1000),
    }));
    if (!(await action("entries", { entries }, "inventory.stock.submitted"))) return;
    // Keep what was not sent, and any row scanned again in the meantime.
    setTallies((prev) => {
      const done = sent.filter((tl) => prev[tl.code] === tl).map((tl) => tl.code);
      forget(done);
      return Object.fromEntries(Object.entries(prev).filter(([code]) => !done.includes(code)));
    });
  }

  const count = detail.data?.count;
  const lines = detail.data?.lines ?? [];
  const uncounted = lines.filter((l) => !l.counted).length;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {count?.reference ?? id.slice(0, 8)} — {count?.status}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {count?.status === "draft" && (
            <Button
              type="button"
              disabled={busy}
              onClick={() => void action("freeze", undefined, "inventory.stock.frozen")}
            >
              {t("inventory.stock.freeze")}
            </Button>
          )}

          {count?.status === "counting" && (
            <section className="space-y-2">
              <p className="text-sm text-muted-foreground">{t("inventory.stock.scanHint")}</p>
              <div className="flex gap-2">
                <Input
                  autoFocus
                  aria-label={t("inventory.stock.keyboardMode")}
                  placeholder={t("inventory.common.scanOrType")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const v = (e.target as HTMLInputElement).value.trim();
                      if (v) onScan(v);
                      (e.target as HTMLInputElement).value = "";
                    }
                  }}
                  className="flex-1"
                />
                <Button type="button" variant="outline" onClick={() => setCamera((c) => !c)}>
                  {t("inventory.stock.cameraMode")}
                </Button>
              </div>
              {camera && (
                <CameraScanner autoStart continuous onResult={(r) => onScan(r.rawValue)} />
              )}
              <ul
                className="max-h-[40vh] space-y-1 overflow-y-auto text-sm"
                aria-label={t("inventory.stock.myTally")}
              >
                {Object.values(tallies).map((tl) => (
                  <li
                    key={tl.code}
                    className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-3 py-2"
                  >
                    <span className={tl.unresolved && !tl.variantId ? "text-destructive" : ""}>
                      {tl.label ?? tl.code}
                    </span>
                    <input
                      type="number"
                      min={0}
                      // The lookup adds the earlier count, so editing waits for it.
                      disabled={!tl.variantId}
                      aria-label={`${tl.label ?? tl.code} ${t("inventory.stock.counted")}`}
                      value={tl.count}
                      onChange={(e) => setCount(tl.code, Math.round(Number(e.target.value)))}
                      className="ml-auto w-20 rounded-md border border-border bg-background px-2 py-1 text-right tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={t("inventory.stock.removeRow", { name: tl.label ?? tl.code })}
                      onClick={() => removeRow(tl.code)}
                    >
                      ×
                    </Button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Button type="button" disabled={busy} onClick={() => void submit()}>
                  {t("inventory.stock.submit")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void action("review", undefined, "inventory.stock.reviewed")}
                >
                  {t("inventory.stock.review")}
                </Button>
              </div>
            </section>
          )}

          {/* Variance report (counting / review / approved) */}
          {count && count.status !== "draft" && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-muted-foreground">
                {t("inventory.stock.variance")}
              </h2>
              <div className="max-h-[40vh] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th className="py-1">{t("inventory.common.variant")}</th>
                      <th className="py-1 text-right">{t("inventory.stock.snapshot")}</th>
                      <th className="py-1 text-right">{t("inventory.stock.counted")}</th>
                      <th className="py-1 text-right">{t("inventory.stock.variance")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => (
                      <tr key={l.id} className="border-t border-border">
                        <td className="py-1 font-mono text-xs">{l.variantId.slice(0, 8)}</td>
                        <td className="py-1 text-right tabular-nums">
                          {fmtQty(l.snapshotQtyMilli)}
                        </td>
                        <td className="py-1 text-right tabular-nums">
                          {l.counted ? fmtQty(l.countedQtyMilli) : t("inventory.stock.notCounted")}
                        </td>
                        <td
                          className={`py-1 text-right tabular-nums ${
                            l.varianceQtyMilli < 0
                              ? "text-destructive"
                              : l.varianceQtyMilli > 0
                                ? "text-green-600"
                                : ""
                          }`}
                        >
                          {fmtQty(l.varianceQtyMilli)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {count.status === "review" && (
                <>
                  {uncounted > 0 && (
                    <div className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
                      <p>{t("inventory.stock.uncountedHint", { count: uncounted })}</p>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4"
                          checked={zeroRest}
                          onChange={(e) => setZeroRest(e.target.checked)}
                        />
                        {t("inventory.stock.uncountedAsZero")}
                      </label>
                    </div>
                  )}
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void action(
                        "approve",
                        zeroRest && uncounted > 0 ? { uncountedAsZero: true } : {},
                        "inventory.stock.approved",
                      )
                    }
                  >
                    {t("inventory.stock.approve")}
                  </Button>
                </>
              )}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
