"use client";

import type { CustomFieldDef, Product } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, Input, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { problemMessage } from "../../../../../lib/problem";

/** Edits the product's custom-field values against the tenant's product field definitions. */
export function CustomTab({ product }: { product: Product }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();

  const defsQuery = useApiQuery<{ defs: CustomFieldDef[] }>({ path: "/catalog/custom-fields" });
  const defs = (defsQuery.data?.defs ?? []).filter(
    (d) => d.entity === "product" && d.archivedAt === null,
  );

  const [values, setValues] = useState<Record<string, unknown>>(product.custom ?? {});
  const update = useApiMutation({ method: "PATCH", path: "/catalog/products/{id}" });

  function setValue(key: string, value: unknown) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  function save() {
    update.mutate(
      { params: { id: product.id }, body: { custom: values } },
      {
        onSuccess: () => {
          void qc.invalidateQueries({ queryKey: ["/catalog/products/{id}"] });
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

  function renderInput(def: CustomFieldDef) {
    const value = values[def.key];
    const id = `cf-${def.key}`;
    switch (def.fieldType) {
      case "boolean":
        return (
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => setValue(def.key, e.target.checked)}
            className="size-4"
          />
        );
      case "select":
        return (
          <select
            id={id}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => setValue(def.key, e.target.value)}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">{t("catalog.common.none")}</option>
            {def.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      case "number":
        return (
          <Input
            id={id}
            type="number"
            value={value == null ? "" : String(value)}
            onChange={(e) =>
              setValue(def.key, e.target.value === "" ? null : Number(e.target.value))
            }
          />
        );
      case "date":
        return (
          <Input
            id={id}
            type="date"
            value={typeof value === "string" ? value : ""}
            onChange={(e) => setValue(def.key, e.target.value)}
          />
        );
      default:
        return (
          <Input
            id={id}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => setValue(def.key, e.target.value)}
          />
        );
    }
  }

  if (defs.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("ui.table.empty")}</p>;
  }

  return (
    <div className="max-w-xl space-y-4">
      {defs.map((def) => (
        <label key={def.id} htmlFor={`cf-${def.key}`} className="flex flex-col gap-1.5 text-sm">
          {def.label}
          {renderInput(def)}
        </label>
      ))}
      <Button type="button" onClick={save} disabled={update.isPending}>
        {update.isPending ? t("catalog.common.saving") : t("catalog.common.save")}
      </Button>
    </div>
  );
}
