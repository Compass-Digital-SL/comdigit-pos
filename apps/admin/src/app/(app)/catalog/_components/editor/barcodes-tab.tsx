"use client";

import type { Barcode, Variant } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, CameraScanner, Input, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { problemMessage } from "../../../../../lib/problem";

/** Barcodes for a product's variants: list, type/scan + add, generate an internal EAN-13, delete. */
export function BarcodesTab({ productId }: { productId: string }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();

  const variantsList = useApiQuery<{ variants: Variant[] }>({
    path: "/catalog/variants",
    query: { productId },
  });
  const variants = variantsList.data?.variants ?? [];
  const [variantId, setVariantId] = useState("");
  useEffect(() => {
    if (!variantId && variants.length > 0) setVariantId(variants[0]?.id ?? "");
  }, [variants, variantId]);

  const barcodesPath = "/catalog/barcodes";
  const list = useApiQuery<{ barcodes: Barcode[] }>(
    { path: barcodesPath, query: { variantId } },
    { enabled: variantId !== "" },
  );
  const barcodes = list.data?.barcodes ?? [];

  const [code, setCode] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [scanning, setScanning] = useState(false);

  const add = useApiMutation({ method: "POST", path: "/catalog/barcodes" });
  const generate = useApiMutation({ method: "POST", path: "/catalog/barcodes/generate" });
  const remove = useApiMutation({ method: "DELETE", path: "/catalog/barcodes/{id}" });

  const invalidate = () => void qc.invalidateQueries({ queryKey: [barcodesPath] });
  const onError = (error: unknown) =>
    toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });

  function addCode() {
    add.mutate(
      { body: { variantId, code, isPrimary } },
      {
        onSuccess: () => {
          setCode("");
          setIsPrimary(false);
          invalidate();
        },
        onError,
      },
    );
  }

  function generateCode() {
    generate.mutate({ body: { variantId, isPrimary } }, { onSuccess: invalidate, onError });
  }

  return (
    <div className="space-y-4">
      <label className="flex flex-col gap-1.5 text-sm">
        {t("catalog.barcodes.variant")}
        <select
          value={variantId}
          onChange={(e) => setVariantId(e.target.value)}
          className="h-10 max-w-sm rounded-md border border-input bg-background px-3 text-sm"
        >
          {variants.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name ?? v.sku}
            </option>
          ))}
        </select>
      </label>

      <ul className="divide-y divide-border rounded-md border border-border">
        {barcodes.map((b: Barcode) => (
          <li key={b.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="font-mono">
              {b.code}
              <span className="ml-2 text-xs text-muted-foreground">{b.symbology}</span>
              {b.isPrimary && (
                <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs">
                  {t("catalog.barcodes.primary")}
                </span>
              )}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                remove.mutate({ params: { id: b.id } }, { onSuccess: invalidate, onError })
              }
            >
              {t("catalog.common.delete")}
            </Button>
          </li>
        ))}
        {barcodes.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted-foreground">{t("catalog.barcodes.empty")}</li>
        )}
      </ul>

      <div className="flex flex-wrap items-end gap-2">
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("catalog.barcodes.scanOrType")}
          aria-label={t("catalog.barcodes.scanOrType")}
          className="max-w-xs font-mono"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(e) => setIsPrimary(e.target.checked)}
            className="size-4"
          />
          {t("catalog.barcodes.primary")}
        </label>
        <Button type="button" onClick={addCode} disabled={!variantId || add.isPending || !code}>
          {t("catalog.barcodes.add")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={generateCode}
          disabled={!variantId || generate.isPending}
        >
          {t("catalog.barcodes.generate")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setScanning((s) => !s)}>
          {t("ui.scanner.start")}
        </Button>
      </div>

      {scanning && (
        <CameraScanner
          autoStart
          onResult={(result) => {
            setCode(result.rawValue);
            setScanning(false);
          }}
          className="max-w-sm"
        />
      )}
    </div>
  );
}
