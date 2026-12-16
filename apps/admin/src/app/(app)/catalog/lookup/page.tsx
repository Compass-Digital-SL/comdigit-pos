"use client";

import type { Barcode, Price, Product, Variant } from "@comdigit/contracts";
import { useApiClient } from "@comdigit/sdk/react";
import { Button, CameraScanner, formatMinorUnits, useToast } from "@comdigit/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { problemMessage } from "../../../../lib/problem";

interface ResolveBarcodeResponse {
  match: { barcode: Barcode; variant: Variant; product: Product } | null;
}

interface LookupResult {
  name: string;
  sku: string;
  prices: { id: string; currency: string; unitPrice: number }[];
}

/** Phone camera price lookup: scan a barcode and see the product and its prices. */
export default function LookupPage() {
  const t = useTranslations();
  const { toast } = useToast();
  const client = useApiClient();
  const router = useRouter();

  const [scanning, setScanning] = useState(true);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [result, setResult] = useState<LookupResult | null>(null);

  async function onCode(code: string) {
    setScanning(false);
    setNotFound(null);
    setResult(null);
    try {
      const resolved = await client.get<ResolveBarcodeResponse>("/catalog/barcodes/resolve", {
        query: { code },
      });
      if (!resolved.match) {
        setNotFound(code);
        return;
      }
      const { variant, product } = resolved.match;
      const prices = await client.get<{ prices: Price[] }>("/pricing/prices", {
        query: { variantId: variant.id },
      });
      setResult({
        name: product.name,
        sku: product.sku,
        prices: prices.prices.map((p) => ({
          id: p.id,
          currency: p.currency,
          unitPrice: p.unitPrice,
        })),
      });
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
      setScanning(true);
    }
  }

  function again() {
    setResult(null);
    setNotFound(null);
    setScanning(true);
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-xl font-semibold">{t("catalog.lookup.title")}</h1>

      {scanning && (
        <>
          <p className="text-sm text-muted-foreground">{t("catalog.lookup.scan")}</p>
          <CameraScanner autoStart onResult={(r) => void onCode(r.rawValue)} />
        </>
      )}

      {notFound && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          {t("catalog.lookup.notFound", { code: notFound })}
        </p>
      )}

      {result && (
        <div className="rounded-md border border-border p-4">
          <p className="text-lg font-semibold">{result.name}</p>
          <p className="mb-2 text-sm text-muted-foreground">{result.sku}</p>
          <ul className="space-y-1">
            {result.prices.length === 0 && (
              <li className="text-sm text-muted-foreground">{t("catalog.prices.empty")}</li>
            )}
            {result.prices.map((p) => (
              <li key={p.id} className="text-xl font-bold tabular-nums">
                {p.currency} {formatMinorUnits(p.unitPrice, 2)}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!scanning && (
        <Button type="button" size="touch" className="w-full" onClick={again}>
          {t("catalog.lookup.again")}
        </Button>
      )}
      <button
        type="button"
        onClick={() => router.push("/catalog")}
        className="w-full text-center text-sm text-muted-foreground underline"
      >
        {t("catalog.common.back")}
      </button>
    </div>
  );
}
