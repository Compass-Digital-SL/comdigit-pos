"use client";

import type { Barcode, ListLocationsResponse, Product, Variant } from "@comdigit/contracts";
import { useApiClient, useApiQuery } from "@comdigit/sdk/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect } from "react";

export type Location = ListLocationsResponse["locations"][number];

/** The tenant's locations (for the location pickers). */
export function useLocations() {
  return useApiQuery<ListLocationsResponse>({ path: "/tenancy/locations" });
}

/** Format a milli quantity (thousandths) as a short decimal string, trailing zeros trimmed. */
export function fmtQty(milli: number): string {
  const neg = milli < 0;
  const abs = Math.abs(milli);
  const whole = Math.trunc(abs / 1000);
  const frac = String(abs % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

interface ResolveBarcodeResponse {
  match: { barcode: Barcode; variant: Variant; product: Product } | null;
}

export interface ResolvedVariant {
  variantId: string;
  name: string;
  sku: string;
}

/**
 * A barcode → variant resolver shared by the transfer builder and the count screen.
 * Resolves against the catalog (same endpoint as the price-lookup screen). Returns
 * null when the code matches nothing.
 */
export function useVariantResolver() {
  const client = useApiClient();
  return useCallback(
    async (code: string): Promise<ResolvedVariant | null> => {
      const resolved = await client.get<ResolveBarcodeResponse>("/catalog/barcodes/resolve", {
        query: { code },
      });
      if (!resolved.match) return null;
      return {
        variantId: resolved.match.variant.id,
        name: resolved.match.product.name,
        sku: resolved.match.product.sku,
      };
    },
    [client],
  );
}

/** A labelled native select of locations; optional "all" entry. */
export function LocationSelect({
  value,
  onChange,
  includeAll,
  excludeId,
  id,
  label,
}: {
  value: string;
  onChange: (id: string) => void;
  includeAll?: boolean;
  excludeId?: string;
  id?: string;
  label?: string;
}) {
  const t = useTranslations();
  const { data } = useLocations();
  const locations = (data?.locations ?? []).filter((l) => l.id !== excludeId);
  // Fill an empty required picker with the first available location once locations
  // load (a required <select> must not sit on "" while visually showing option 0).
  // Mutual exclusion between two pickers is the caller's job — see CreateTransfer —
  // so this effect never *reassigns* a value, which would make paired pickers oscillate.
  const firstId = locations[0]?.id;
  useEffect(() => {
    if (!includeAll && !value && firstId) onChange(firstId);
  }, [includeAll, value, firstId, onChange]);
  return (
    <select
      id={id}
      aria-label={label ?? t("inventory.common.location")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-md border border-border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {includeAll && <option value="">{t("inventory.common.allLocations")}</option>}
      {locations.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  );
}
