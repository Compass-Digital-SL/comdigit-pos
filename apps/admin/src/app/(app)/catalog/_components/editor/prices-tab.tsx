"use client";

import type { Location, Price, PriceLevel, Unit, Variant } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, formatMinorUnits, Input, MoneyInput, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useCapabilities } from "../../../../../lib/capabilities";
import { problemMessage } from "../../../../../lib/problem";

/** Prices for a product's variants, scoped by level/location/unit where those modules are on. */
export function PricesTab({ productId }: { productId: string }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { hasModule } = useCapabilities();

  const variantsList = useApiQuery<{ variants: Variant[] }>({
    path: "/catalog/variants",
    query: { productId },
  });
  const variants = variantsList.data?.variants ?? [];
  const [variantId, setVariantId] = useState("");
  useEffect(() => {
    if (!variantId && variants.length > 0) setVariantId(variants[0]?.id ?? "");
  }, [variants, variantId]);

  const levels = useApiQuery<{ priceLevels: PriceLevel[] }>({ path: "/pricing/price-levels" });
  const locations = useApiQuery<{ locations: Location[] }>({ path: "/tenancy/locations" });
  const units = useApiQuery<{ units: Unit[] }>({ path: "/catalog/units" });

  const pricesPath = "/pricing/prices";
  const list = useApiQuery<{ prices: Price[] }>(
    { path: pricesPath, query: { variantId } },
    { enabled: variantId !== "" },
  );
  const prices = list.data?.prices ?? [];

  const [amount, setAmount] = useState<number | null>(null);
  const [priceLevelId, setPriceLevelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");

  const create = useApiMutation({ method: "POST", path: pricesPath });
  const archive = useApiMutation({ method: "POST", path: "/pricing/prices/{id}/archive" });

  const invalidate = () => void qc.invalidateQueries({ queryKey: [pricesPath] });
  const onError = (error: unknown) =>
    toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });

  function addPrice() {
    if (amount === null) return;
    const body: Record<string, unknown> = { variantId, unitPrice: amount };
    if (priceLevelId) body.priceLevelId = priceLevelId;
    if (locationId) body.locationId = locationId;
    if (unitId) body.unitId = unitId;
    if (effectiveFrom) body.effectiveFrom = new Date(effectiveFrom).toISOString();
    create.mutate(
      { body },
      {
        onSuccess: () => {
          setAmount(null);
          setEffectiveFrom("");
          invalidate();
          toast({ description: t("catalog.common.saved") });
        },
        onError,
      },
    );
  }

  const levelName = (id: string | null) =>
    id
      ? (levels.data?.priceLevels.find((l) => l.id === id)?.name ?? "")
      : t("catalog.prices.default");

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
        {prices.map((p: Price) => (
          <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span>
              <span className="font-medium tabular-nums">
                {p.currency} {formatMinorUnits(p.unitPrice, 2)}
              </span>
              <span className="ml-2 text-muted-foreground">{levelName(p.priceLevelId)}</span>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                archive.mutate(
                  { params: { id: p.id }, body: {} },
                  { onSuccess: invalidate, onError },
                )
              }
            >
              {t("catalog.common.archive")}
            </Button>
          </li>
        ))}
        {prices.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted-foreground">{t("catalog.prices.empty")}</li>
        )}
      </ul>

      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor="price-amount" className="flex flex-col gap-1 text-sm">
          {t("catalog.prices.amount")}
          <MoneyInput id="price-amount" value={amount} onValueChange={setAmount} className="w-40" />
        </label>
        {hasModule("price-levels") && (
          <label className="flex flex-col gap-1 text-sm">
            {t("catalog.prices.level")}
            <select
              value={priceLevelId}
              onChange={(e) => setPriceLevelId(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("catalog.prices.default")}</option>
              {(levels.data?.priceLevels ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {hasModule("multi-location") && (
          <label className="flex flex-col gap-1 text-sm">
            {t("catalog.prices.location")}
            <select
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("catalog.common.none")}</option>
              {(locations.data?.locations ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {hasModule("units-conversion") && (
          <label className="flex flex-col gap-1 text-sm">
            {t("catalog.prices.unit")}
            <select
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{t("catalog.common.none")}</option>
              {(units.data?.units ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label htmlFor="price-from" className="flex flex-col gap-1 text-sm">
          {t("catalog.prices.from")}
          <Input
            id="price-from"
            type="date"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
          />
        </label>
        <Button
          type="button"
          onClick={addPrice}
          disabled={!variantId || amount === null || create.isPending}
        >
          {t("catalog.prices.add")}
        </Button>
      </div>
    </div>
  );
}
