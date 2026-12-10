"use client";

import type { Product } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useCapabilities } from "../../../../lib/capabilities";
import { BarcodesTab } from "./editor/barcodes-tab";
import { CustomTab } from "./editor/custom-tab";
import { GeneralForm } from "./editor/general-form";
import { ImagesTab } from "./editor/images-tab";
import { PharmacyTab } from "./editor/pharmacy-tab";
import { PricesTab } from "./editor/prices-tab";
import { VariantsTab } from "./editor/variants-tab";

type TabId = "general" | "variants" | "barcodes" | "prices" | "pharmacy" | "custom" | "images";

/** The product editor. New products show only General until saved; an existing product shows every tab. */
export function ProductEditor({ productId }: { productId: string | null }) {
  const t = useTranslations();
  const router = useRouter();
  const { hasModule } = useCapabilities();
  const [tab, setTab] = useState<TabId>("general");

  const productQuery = useApiQuery<{ product: Product }>(
    { path: "/catalog/products/{id}", params: productId ? { id: productId } : {} },
    { enabled: productId !== null },
  );
  const product = productQuery.data?.product ?? null;
  const isNew = productId === null;

  const tabs: { id: TabId; label: string }[] = [
    { id: "general", label: t("catalog.editor.general") },
    { id: "variants", label: t("catalog.editor.variants") },
    { id: "barcodes", label: t("catalog.editor.barcodes") },
    { id: "prices", label: t("catalog.editor.prices") },
    ...(hasModule("pharmacy")
      ? [{ id: "pharmacy" as const, label: t("catalog.editor.pharmacy") }]
      : []),
    { id: "custom", label: t("catalog.editor.custom") },
    { id: "images", label: t("catalog.editor.images") },
  ];

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => router.push("/catalog")}
          className="text-sm text-muted-foreground underline"
        >
          ← {t("catalog.common.back")}
        </button>
        <h1 className="text-xl font-semibold">
          {isNew ? t("catalog.editor.newTitle") : (product?.name ?? t("catalog.editor.editTitle"))}
        </h1>
      </div>

      {!isNew && (
        <nav
          className="mb-4 flex gap-1 overflow-x-auto border-b border-border"
          aria-label={t("catalog.editor.editTitle")}
        >
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              aria-current={tab === tb.id ? "page" : undefined}
              onClick={() => setTab(tb.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                tab === tb.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tb.label}
            </button>
          ))}
        </nav>
      )}

      {isNew && (
        <GeneralForm product={null} onCreated={(id) => router.replace(`/catalog/products/${id}`)} />
      )}

      {!isNew && tab === "general" && product && (
        // Keyed by the product id so the form re-initialises from real data once
        // the async fetch resolves (useZodForm captures its defaults at mount).
        <GeneralForm
          key={product.id}
          product={product}
          onCreated={(id) => router.replace(`/catalog/products/${id}`)}
        />
      )}
      {!isNew && tab === "general" && !product && (
        <p className="text-sm text-muted-foreground">{t("catalog.common.loading")}</p>
      )}

      {!isNew && product && (
        <>
          {tab === "variants" && <VariantsTab productId={product.id} />}
          {tab === "barcodes" && <BarcodesTab productId={product.id} />}
          {tab === "prices" && <PricesTab productId={product.id} />}
          {tab === "pharmacy" && hasModule("pharmacy") && <PharmacyTab product={product} />}
          {tab === "custom" && <CustomTab product={product} />}
          {tab === "images" && <ImagesTab productId={product.id} />}
        </>
      )}
    </div>
  );
}
