"use client";

import type { Variant } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, Input, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useCapabilities } from "../../../../../lib/capabilities";
import { problemMessage } from "../../../../../lib/problem";

/** Variants of a product: the default variant plus any extras (gated by the `variants` module). */
export function VariantsTab({ productId }: { productId: string }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { hasModule } = useCapabilities();

  const listPath = "/catalog/variants";
  const list = useApiQuery<{ variants: Variant[] }>({ path: listPath, query: { productId } });
  const variants = list.data?.variants ?? [];

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const create = useApiMutation({ method: "POST", path: "/catalog/variants" });

  function add() {
    create.mutate(
      { body: { productId, sku, name: name || null } },
      {
        onSuccess: () => {
          setSku("");
          setName("");
          void qc.invalidateQueries({ queryKey: [listPath] });
          toast({ description: t("catalog.common.saved") });
        },
        onError: (error) =>
          toast({
            variant: "danger",
            description: problemMessage(error, t("admin.error.generic")),
          }),
      },
    );
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border rounded-md border border-border">
        {variants.map((v: Variant) => (
          <li key={v.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span>
              {v.name ?? v.sku}
              <span className="ml-2 text-muted-foreground">{v.sku}</span>
            </span>
            {v.isDefault && (
              <span className="rounded bg-muted px-2 py-0.5 text-xs">
                {t("catalog.variants.default")}
              </span>
            )}
          </li>
        ))}
        {variants.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted-foreground">{t("catalog.variants.empty")}</li>
        )}
      </ul>

      {hasModule("variants") && (
        <div className="flex flex-wrap items-end gap-2">
          <Input
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder={t("catalog.products.sku")}
            aria-label={t("catalog.products.sku")}
            className="max-w-[12rem]"
          />
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("catalog.variants.name")}
            aria-label={t("catalog.variants.name")}
            className="max-w-[12rem]"
          />
          <Button type="button" onClick={add} disabled={create.isPending || sku.length === 0}>
            {t("catalog.variants.add")}
          </Button>
        </div>
      )}
    </div>
  );
}
