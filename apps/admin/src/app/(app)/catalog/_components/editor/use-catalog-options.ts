"use client";

import type { Brand, Category, TaxClass, Unit } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";

export interface Option {
  value: string;
  label: string;
}

/** The select options the product editor needs (categories, brands, tax classes, units). */
export function useCatalogOptions() {
  const categories = useApiQuery<{ categories: Category[] }>({ path: "/catalog/categories" });
  const brands = useApiQuery<{ brands: Brand[] }>({ path: "/catalog/brands" });
  const taxClasses = useApiQuery<{ taxClasses: TaxClass[] }>({ path: "/catalog/tax-classes" });
  const units = useApiQuery<{ units: Unit[] }>({ path: "/catalog/units" });

  const toOptions = <T extends { id: string; name: string }>(rows: T[] | undefined): Option[] =>
    (rows ?? []).map((r) => ({ value: r.id, label: r.name }));

  return {
    categories: toOptions(categories.data?.categories),
    brands: toOptions(brands.data?.brands),
    taxClasses: toOptions(taxClasses.data?.taxClasses),
    units: toOptions(units.data?.units),
  };
}
