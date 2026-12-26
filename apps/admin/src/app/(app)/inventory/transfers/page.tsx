"use client";

import type { Transfer, TransferLine } from "@comdigit/contracts";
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
import { useEffect, useRef, useState } from "react";
import { problemMessage } from "../../../../lib/problem";
import { fmtQty, LocationSelect, useLocations, useVariantResolver } from "../_components/shared";

export const dynamic = "force-dynamic";

interface DraftLine {
  id: string;
  variantId: string;
  label: string;
  qtyMilli: number;
}

export default function TransfersPage() {
  const t = useTranslations();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const list = useApiQuery<{ transfers: Transfer[]; total: number }>({
    path: "/inventory/transfers",
    query: filter ? { status: filter } : {},
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t("inventory.transfers.title")}</h1>
        <Button type="button" onClick={() => setCreating(true)}>
          {t("inventory.transfers.new")}
        </Button>
      </div>

      <select
        aria-label={t("inventory.transfers.status")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="h-10 rounded-md border border-border bg-background px-3 text-sm"
      >
        <option value="">{t("inventory.transfers.status")}: *</option>
        {["draft", "sent", "received", "closed", "cancelled"].map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2">{t("inventory.transfers.reference")}</th>
              <th className="px-3 py-2">{t("inventory.transfers.status")}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {list.data?.transfers.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-muted-foreground">
                  {t("inventory.common.empty")}
                </td>
              </tr>
            )}
            {list.data?.transfers.map((tr) => (
              <tr key={tr.id} className="border-t border-border">
                <td className="px-3 py-2">{tr.reference ?? tr.id.slice(0, 8)}</td>
                <td className="px-3 py-2">{tr.status}</td>
                <td className="px-3 py-2 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => setOpen(tr.id)}>
                    {t("inventory.common.add")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && <CreateTransfer onClose={() => setCreating(false)} />}
      {open && <TransferDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CreateTransfer({ onClose }: { onClose: () => void }) {
  const t = useTranslations();
  const client = useApiClient();
  const qc = useQueryClient();
  const { toast } = useToast();
  const resolve = useVariantResolver();
  const { data: locs } = useLocations();
  const allLocs = locs?.locations ?? [];

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const seeded = useRef(false);
  // Seed two *distinct* defaults once, the first time locations load (To = first
  // location that is not From), so the dialog never opens with From === To. Both
  // pickers then list every location; `create()` guards against From === To.
  useEffect(() => {
    const first = allLocs[0];
    if (seeded.current || !first) return;
    seeded.current = true;
    const firstId = first.id;
    setFrom(firstId);
    setTo(allLocs.find((l) => l.id !== firstId)?.id ?? firstId);
  }, [allLocs]);
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("1");
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);

  async function addLine(rawCode: string) {
    setScan(false);
    const resolved = await resolve(rawCode).catch(() => null);
    if (!resolved) {
      toast({ variant: "danger", description: t("inventory.stock.notFound", { code: rawCode }) });
      return;
    }
    const milli = Math.round(Number(qty) * 1000) || 1000;
    setLines((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        variantId: resolved.variantId,
        label: `${resolved.name} (${resolved.sku})`,
        qtyMilli: milli,
      },
    ]);
    setCode("");
    setQty("1");
  }

  async function create() {
    if (from === to) {
      toast({ variant: "danger", description: t("inventory.transfers.sameLocation") });
      return;
    }
    if (lines.length === 0) {
      toast({ variant: "danger", description: t("inventory.transfers.noLines") });
      return;
    }
    setBusy(true);
    try {
      await client.request("POST", "/inventory/transfers", {
        body: {
          fromLocationId: from,
          toLocationId: to,
          reference: reference || undefined,
          lines: lines.map((l) => ({ variantId: l.variantId, qtyMilli: l.qtyMilli })),
        },
      });
      toast({ description: t("inventory.transfers.created") });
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
          <DialogTitle>{t("inventory.transfers.new")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <div className="flex flex-col gap-1">
              <Label>{t("inventory.transfers.from")}</Label>
              <LocationSelect value={from} onChange={setFrom} />
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t("inventory.transfers.to")}</Label>
              <LocationSelect value={to} onChange={setTo} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="ref">{t("inventory.transfers.reference")}</Label>
            <Input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-40 flex-1 flex-col gap-1">
              <Label htmlFor="code">{t("inventory.common.scanOrType")}</Label>
              <Input
                id="code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && code && void addLine(code)}
              />
            </div>
            <div className="flex w-24 flex-col gap-1">
              <Label htmlFor="qty">{t("inventory.common.quantity")}</Label>
              <Input
                id="qty"
                inputMode="decimal"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
            <Button type="button" onClick={() => code && void addLine(code)}>
              {t("inventory.transfers.addLine")}
            </Button>
            <Button type="button" variant="outline" onClick={() => setScan((s) => !s)}>
              {t("inventory.stock.cameraMode")}
            </Button>
          </div>
          {scan && <CameraScanner autoStart onResult={(r) => void addLine(r.rawValue)} />}

          <ul className="space-y-1 text-sm">
            {lines.map((l) => (
              <li key={l.id} className="flex justify-between rounded-md bg-muted/40 px-3 py-2">
                <span>{l.label}</span>
                <span className="tabular-nums">{fmtQty(l.qtyMilli)}</span>
              </li>
            ))}
          </ul>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("inventory.common.cancel")}
            </Button>
            <Button type="button" onClick={create} disabled={busy}>
              {t("inventory.transfers.create")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TransferDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations();
  const client = useApiClient();
  const qc = useQueryClient();
  const { toast } = useToast();
  const detail = useApiQuery<{ transfer: Transfer; lines: TransferLine[] }>({
    path: "/inventory/transfers/{id}",
    params: { id },
  });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function action(verb: string, body?: unknown, okKey?: string) {
    setBusy(true);
    try {
      await client.request("POST", `/inventory/transfers/${id}/${verb}`, body ? { body } : {});
      if (okKey) toast({ description: t(okKey) });
      await qc.invalidateQueries();
      await detail.refetch();
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    } finally {
      setBusy(false);
    }
  }

  const transfer = detail.data?.transfer;
  const lines = detail.data?.lines ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {transfer?.reference ?? id.slice(0, 8)} — {transfer?.status}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1">{t("inventory.common.variant")}</th>
                <th className="py-1 text-right">{t("inventory.transfers.dispatched")}</th>
                <th className="py-1 text-right">{t("inventory.transfers.received")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="py-1 font-mono text-xs">{l.variantId.slice(0, 8)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtQty(l.qtyMilli)}</td>
                  <td className="py-1 text-right tabular-nums">{fmtQty(l.receivedQtyMilli)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-wrap gap-2">
            {transfer?.status === "draft" && (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => void action("send", undefined, "inventory.transfers.sent")}
                >
                  {t("inventory.transfers.send")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void action("cancel")}
                >
                  {t("inventory.transfers.cancel")}
                </Button>
              </>
            )}
            {(transfer?.status === "sent" || transfer?.status === "received") && (
              <>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void action(
                      "receive",
                      {
                        lines: lines
                          .filter((l) => l.receivedQtyMilli < l.qtyMilli)
                          .map((l) => ({
                            lineId: l.id,
                            receivedMilli: l.qtyMilli - l.receivedQtyMilli,
                          })),
                      },
                      "inventory.transfers.receivedMsg",
                    )
                  }
                >
                  {t("inventory.transfers.receive")} (↑)
                </Button>
                <div className="flex items-end gap-2">
                  <Input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={t("inventory.transfers.discrepancyReason")}
                    className="w-56"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void action(
                        "close",
                        reason ? { discrepancyReason: reason } : {},
                        "inventory.transfers.closed",
                      )
                    }
                  >
                    {t("inventory.transfers.close")}
                  </Button>
                </div>
              </>
            )}
            <a
              href={`/inventory/transfers/${id}/note`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center rounded-md border border-border px-3 text-sm hover:bg-muted"
            >
              {t("inventory.transfers.note")}
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
