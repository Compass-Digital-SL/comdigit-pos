"use client";

import type { LowStockItem, Movement, Serial, StockLevel } from "@comdigit/contracts";

interface WarrantyResult {
  serial: Serial;
  warrantyEnd: string | null;
  inWarranty: boolean;
  saleId: string | null;
  customerId: string | null;
  customerName: string | null;
}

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
import { useState } from "react";
import { problemMessage } from "../../../lib/problem";
import { fmtQty, LocationSelect } from "./_components/shared";

export const dynamic = "force-dynamic";

export default function InventoryLevelsPage() {
  const t = useTranslations();
  const [location, setLocation] = useState("");
  const [variantFilter, setVariantFilter] = useState("");

  const levels = useApiQuery<{ levels: StockLevel[]; total: number }>({
    path: "/inventory/levels",
    query: {
      ...(location ? { locationId: location } : {}),
      ...(variantFilter ? { variantId: variantFilter } : {}),
      limit: 200,
    },
  });
  const low = useApiQuery<{ items: LowStockItem[] }>({
    path: "/inventory/low-stock",
    query: location ? { locationId: location } : {},
  });
  const negative = useApiQuery<{ items: StockLevel[] }>({ path: "/inventory/levels/negative" });

  const [history, setHistory] = useState<{ variantId: string; locationId: string } | null>(null);
  const [adjust, setAdjust] = useState<{ variantId: string; locationId: string } | null>(null);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">{t("inventory.levels.title")}</h1>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="loc">{t("inventory.common.location")}</Label>
          <LocationSelect id="loc" value={location} onChange={setLocation} includeAll />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="variant">{t("inventory.common.variant")}</Label>
          <Input
            id="variant"
            value={variantFilter}
            onChange={(e) => setVariantFilter(e.target.value.trim())}
            placeholder="variant id"
            className="w-64"
          />
        </div>
      </div>

      {/* Levels */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("inventory.levels.onHand")}
        </h2>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2">{t("inventory.common.variant")}</th>
                <th className="px-3 py-2">{t("inventory.common.location")}</th>
                <th className="px-3 py-2 text-right">{t("inventory.levels.onHand")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {levels.isLoading && (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-muted-foreground">
                    {t("inventory.common.loading")}
                  </td>
                </tr>
              )}
              {levels.data?.levels.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-4 text-muted-foreground">
                    {t("inventory.common.empty")}
                  </td>
                </tr>
              )}
              {levels.data?.levels.map((l) => (
                <tr key={`${l.variantId}-${l.locationId}`} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">{l.variantId.slice(0, 8)}</td>
                  <td className="px-3 py-2 font-mono text-xs">{l.locationId.slice(0, 8)}</td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums ${l.qtyMilli < 0 ? "text-destructive" : ""}`}
                  >
                    {fmtQty(l.qtyMilli)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setHistory({ variantId: l.variantId, locationId: l.locationId })
                        }
                      >
                        {t("inventory.levels.history")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          setAdjust({ variantId: l.variantId, locationId: l.locationId })
                        }
                      >
                        {t("inventory.levels.adjust")}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Low stock */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("inventory.levels.lowStock")}
        </h2>
        <ul className="space-y-1 text-sm">
          {low.data?.items.length === 0 && (
            <li className="text-muted-foreground">{t("inventory.common.empty")}</li>
          )}
          {low.data?.items.map((i) => (
            <li
              key={`${i.variantId}-${i.locationId}`}
              className="flex justify-between rounded-md bg-muted/40 px-3 py-2"
            >
              <span className="font-mono text-xs">{i.variantId.slice(0, 8)}</span>
              <span className="tabular-nums">
                {fmtQty(i.qtyMilli)} / {t("inventory.levels.reorderPoint")}{" "}
                {fmtQty(i.reorderPointMilli)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Negative / oversold */}
      {negative.data && negative.data.items.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-destructive">
            {t("inventory.levels.negative")}
          </h2>
          <ul className="space-y-1 text-sm">
            {negative.data.items.map((i) => (
              <li
                key={`${i.variantId}-${i.locationId}`}
                className="flex justify-between rounded-md border border-destructive/40 px-3 py-2"
              >
                <span className="font-mono text-xs">{i.variantId.slice(0, 8)}</span>
                <span className="tabular-nums text-destructive">{fmtQty(i.qtyMilli)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SerialLookup />

      {history && (
        <HistoryDialog
          variantId={history.variantId}
          locationId={history.locationId}
          onClose={() => setHistory(null)}
        />
      )}
      {adjust && (
        <AdjustDialog
          variantId={adjust.variantId}
          locationId={adjust.locationId}
          onClose={() => setAdjust(null)}
        />
      )}
    </div>
  );
}

function HistoryDialog({
  variantId,
  locationId,
  onClose,
}: {
  variantId: string;
  locationId: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const { data, isLoading } = useApiQuery<{ movements: Movement[]; total: number }>({
    path: "/inventory/movements",
    query: { variantId, locationId, limit: 100 },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("inventory.levels.movements")}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1">{t("inventory.levels.when")}</th>
                <th className="py-1">{t("inventory.levels.reason")}</th>
                <th className="py-1 text-right">{t("inventory.common.quantity")}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={3} className="py-3 text-muted-foreground">
                    {t("inventory.common.loading")}
                  </td>
                </tr>
              )}
              {data?.movements.map((m) => (
                <tr key={m.id} className="border-t border-border">
                  <td className="py-1">{new Date(m.occurredAt).toLocaleString()}</td>
                  <td className="py-1">{m.reason}</td>
                  <td
                    className={`py-1 text-right tabular-nums ${m.qtyMilli < 0 ? "text-destructive" : ""}`}
                  >
                    {fmtQty(m.qtyMilli)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({
  variantId,
  locationId,
  onClose,
}: {
  variantId: string;
  locationId: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const client = useApiClient();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    const delta = Math.round(Number(qty) * 1000);
    if (!Number.isFinite(delta) || delta === 0) return;
    setBusy(true);
    try {
      await client.request("POST", "/inventory/adjust", {
        body: {
          variantId,
          locationId,
          qtyMilli: delta,
          reason: "adjustment",
          note: reason || undefined,
        },
      });
      toast({ description: t("inventory.levels.adjusted") });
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
          <DialogTitle>{t("inventory.levels.adjustTitle")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="adj-qty">{t("inventory.levels.adjustDelta")}</Label>
            <Input
              id="adj-qty"
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="-1"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="adj-reason">{t("inventory.common.reason")}</Label>
            <Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("inventory.common.cancel")}
            </Button>
            <Button type="button" onClick={submit} disabled={busy}>
              {t("inventory.common.save")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SerialLookup() {
  const t = useTranslations();
  const client = useApiClient();
  const { toast } = useToast();
  const [serial, setSerial] = useState("");
  const [result, setResult] = useState<WarrantyResult | null>(null);
  const [scan, setScan] = useState(false);

  async function lookup(code: string) {
    setScan(false);
    setSerial(code);
    try {
      const res = await client.get<WarrantyResult>("/inventory/warranty", {
        query: { serial: code },
      });
      setResult(res);
    } catch (error) {
      setResult(null);
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    }
  }

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-muted-foreground">
        {t("inventory.levels.serialLookup")}
      </h2>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          value={serial}
          onChange={(e) => setSerial(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && serial && void lookup(serial)}
          placeholder={t("inventory.levels.serialPlaceholder")}
          className="w-72"
        />
        <Button type="button" onClick={() => serial && void lookup(serial)}>
          {t("inventory.common.add")}
        </Button>
        <Button type="button" variant="outline" onClick={() => setScan((s) => !s)}>
          {t("inventory.stock.cameraMode")}
        </Button>
      </div>
      {scan && <CameraScanner autoStart onResult={(r) => void lookup(r.rawValue)} />}
      {result && (
        <div className="rounded-md border border-border p-3 text-sm">
          <p className="font-mono">{result.serial.serial}</p>
          <p>
            {result.serial.status} ·{" "}
            <span className={result.inWarranty ? "text-green-600" : "text-muted-foreground"}>
              {result.inWarranty
                ? t("inventory.levels.inWarranty")
                : t("inventory.levels.outOfWarranty")}
            </span>
            {result.warrantyEnd ? ` (${result.warrantyEnd})` : ""}
          </p>
          {result.customerName && <p className="text-muted-foreground">{result.customerName}</p>}
        </div>
      )}
    </section>
  );
}
