"use client";

import type { CapabilitiesResponse, Product, Variant } from "@comdigit/contracts";
import { useApiClient } from "@comdigit/sdk/react";
import { Button, CameraScanner, Input, MoneyInput, useToast } from "@comdigit/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { newPriceScope } from "../../../../lib/price-scope";
import { problemMessage } from "../../../../lib/problem";

/**
 * Phone quick-add: scan a barcode (or skip), type a name and price, save. The
 * save creates the product, attaches the scanned barcode to its default variant
 * and sets a base price (at the active location when the caller's role is limited
 * to it) — the shop-floor "add a product in ≤ 30 s" flow (T15 AC).
 */
export default function QuickAddPage() {
  const t = useTranslations();
  const { toast } = useToast();
  const client = useApiClient();
  const router = useRouter();

  const [scanning, setScanning] = useState(true);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!name || price === null) return;
    setSaving(true);
    try {
      // Checked first, and fresh, so a refused price never leaves half a product.
      const scope = newPriceScope(await client.get<CapabilitiesResponse>("/me/capabilities"));
      if (!scope) {
        toast({ variant: "danger", description: t("catalog.quickAdd.cannotPrice") });
        return;
      }
      const sku = code || `QA-${Date.now()}`;
      const created = await client.post<{ product: Product }>("/catalog/products", {
        body: { sku, name },
      });
      const productId = created.product.id;
      const variants = await client.get<{ variants: Variant[] }>("/catalog/variants", {
        query: { productId },
      });
      const variantId = variants.variants.find((v) => v.isDefault)?.id ?? variants.variants[0]?.id;
      if (variantId) {
        if (code) {
          await client.post("/catalog/barcodes", {
            body: { variantId, code, isPrimary: true },
          });
        }
        await client.post("/pricing/prices", { body: { variantId, unitPrice: price, ...scope } });
      }
      toast({ description: t("catalog.quickAdd.saved") });
      setCode("");
      setName("");
      setPrice(null);
      setScanning(true);
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-xl font-semibold">{t("catalog.quickAdd.title")}</h1>

      {scanning ? (
        <CameraScanner
          autoStart
          onResult={(result) => {
            setCode(result.rawValue);
            setScanning(false);
          }}
        />
      ) : (
        <p className="rounded-md bg-muted px-3 py-2 text-sm">
          {code ? t("catalog.quickAdd.scanned", { code }) : t("catalog.quickAdd.skipScan")}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setScanning((s) => !s)}>
          {scanning ? t("ui.scanner.stop") : t("catalog.quickAdd.scan")}
        </Button>
        {scanning && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setScanning(false)}>
            {t("catalog.quickAdd.skipScan")}
          </Button>
        )}
      </div>

      <label htmlFor="qa-name" className="flex flex-col gap-1.5 text-sm">
        {t("catalog.quickAdd.name")}
        <Input id="qa-name" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label htmlFor="qa-price" className="flex flex-col gap-1.5 text-sm">
        {t("catalog.quickAdd.price")}
        <MoneyInput id="qa-price" value={price} onValueChange={setPrice} />
      </label>

      <Button
        type="button"
        size="touch"
        className="w-full"
        onClick={save}
        disabled={saving || !name || price === null}
      >
        {saving ? t("catalog.common.saving") : t("catalog.quickAdd.save")}
      </Button>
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
