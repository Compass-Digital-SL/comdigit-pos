"use client";

import type { Product } from "@comdigit/contracts";
import { useApiMutation, useQueryClient } from "@comdigit/sdk/react";
import { Button, Form, Input, useToast, useZodForm } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { useCapabilities } from "../../../../../lib/capabilities";
import { fieldErrors, problemMessage } from "../../../../../lib/problem";
import { CheckboxField, Field, SelectField, TextField } from "../fields";
import { useCatalogOptions } from "./use-catalog-options";

const UiGeneral = z.object({
  sku: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  categoryId: z.string().optional(),
  brandId: z.string().optional(),
  taxClassId: z.string().optional(),
  baseUnitId: z.string().optional(),
  trackSerial: z.boolean().optional(),
  trackBatch: z.boolean().optional(),
  sellByDecimal: z.boolean().optional(),
  rxOnly: z.boolean().optional(),
  warrantyType: z.enum(["none", "manufacturer", "seller"]).optional(),
  warrantyMonths: z.string().optional(),
});
type UiGeneral = z.input<typeof UiGeneral>;

function emptyToNull(value: string | undefined): string | null {
  return value && value.length > 0 ? value : null;
}

/**
 * The product editor's General tab: identity, classification and module-gated
 * flags. Creating a product returns its default variant; on create we hand the
 * new id up so the editor can reveal the variant/barcode/price tabs.
 */
export function GeneralForm({
  product,
  onCreated,
}: {
  product: Product | null;
  onCreated: (id: string) => void;
}) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { hasModule } = useCapabilities();
  const options = useCatalogOptions();

  const form = useZodForm(UiGeneral, {
    defaultValues: {
      sku: product?.sku ?? "",
      name: product?.name ?? "",
      description: product?.description ?? "",
      categoryId: product?.categoryId ?? "",
      brandId: product?.brandId ?? "",
      taxClassId: product?.taxClassId ?? "",
      baseUnitId: product?.baseUnitId ?? "",
      trackSerial: product?.trackSerial ?? false,
      trackBatch: product?.trackBatch ?? false,
      sellByDecimal: product?.sellByDecimal ?? false,
      rxOnly: product?.rxOnly ?? false,
      warrantyType: product?.warrantyType ?? "none",
      warrantyMonths: product?.warrantyMonths != null ? String(product.warrantyMonths) : "",
    },
  });

  const create = useApiMutation<{ product: Product }>({
    method: "POST",
    path: "/catalog/products",
  });
  const update = useApiMutation<{ product: Product }>({
    method: "PATCH",
    path: "/catalog/products/{id}",
  });

  const onSubmit = form.handleSubmit((values: UiGeneral) => {
    const body: Record<string, unknown> = {
      sku: values.sku,
      name: values.name,
      description: emptyToNull(values.description),
      categoryId: emptyToNull(values.categoryId),
      brandId: emptyToNull(values.brandId),
      taxClassId: emptyToNull(values.taxClassId),
      baseUnitId: emptyToNull(values.baseUnitId),
    };
    if (hasModule("serials-warranty")) {
      body.trackSerial = values.trackSerial ?? false;
      body.warrantyType = values.warrantyType ?? "none";
      body.warrantyMonths =
        values.warrantyMonths && values.warrantyMonths.length > 0
          ? Number(values.warrantyMonths)
          : null;
    }
    if (hasModule("batches-expiry")) body.trackBatch = values.trackBatch ?? false;
    if (hasModule("units-conversion")) body.sellByDecimal = values.sellByDecimal ?? false;
    if (hasModule("pharmacy")) body.rxOnly = values.rxOnly ?? false;

    const onError = (error: unknown) => {
      const fields = fieldErrors(error);
      for (const [field, message] of Object.entries(fields)) {
        form.setError(field as never, { message });
      }
      if (Object.keys(fields).length === 0) {
        toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
      }
    };

    if (product) {
      update.mutate(
        { params: { id: product.id }, body },
        {
          onSuccess: () => {
            void qc.invalidateQueries({ queryKey: ["/catalog/products/{id}"] });
            toast({ description: t("catalog.common.saved") });
          },
          onError,
        },
      );
    } else {
      create.mutate(
        { body },
        {
          onSuccess: (res) => {
            toast({ description: t("catalog.common.saved") });
            onCreated(res.product.id);
          },
          onError,
        },
      );
    }
  });

  const pending = create.isPending || update.isPending;

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="max-w-2xl space-y-4">
        <TextField name="sku" label={t("catalog.products.sku")} autoFocus />
        <TextField name="name" label={t("catalog.common.name")} />
        <Field name="description" label={t("catalog.editor.description")}>
          <textarea
            {...form.register("description")}
            rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Field>
        <SelectField
          name="categoryId"
          label={t("catalog.products.category")}
          placeholder={t("catalog.common.none")}
          options={options.categories}
        />
        <SelectField
          name="brandId"
          label={t("catalog.products.brand")}
          placeholder={t("catalog.common.none")}
          options={options.brands}
        />
        <SelectField
          name="taxClassId"
          label={t("catalog.editor.taxClass")}
          placeholder={t("catalog.common.none")}
          options={options.taxClasses}
        />
        <SelectField
          name="baseUnitId"
          label={t("catalog.editor.baseUnit")}
          placeholder={t("catalog.common.none")}
          options={options.units}
        />

        <fieldset className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">{t("catalog.editor.flags")}</legend>
          {hasModule("serials-warranty") && (
            <CheckboxField name="trackSerial" label={t("catalog.editor.trackSerial")} />
          )}
          {hasModule("batches-expiry") && (
            <CheckboxField name="trackBatch" label={t("catalog.editor.trackBatch")} />
          )}
          {hasModule("units-conversion") && (
            <CheckboxField name="sellByDecimal" label={t("catalog.editor.sellByDecimal")} />
          )}
          {hasModule("pharmacy") && (
            <CheckboxField name="rxOnly" label={t("catalog.editor.rxOnly")} />
          )}
        </fieldset>

        {hasModule("serials-warranty") && (
          <fieldset className="space-y-2 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">{t("catalog.editor.warranty")}</legend>
            <SelectField
              name="warrantyType"
              label={t("catalog.editor.warrantyType")}
              options={[
                { value: "none", label: t("catalog.editor.warranty.none") },
                { value: "manufacturer", label: t("catalog.editor.warranty.manufacturer") },
                { value: "seller", label: t("catalog.editor.warranty.seller") },
              ]}
            />
            <Field name="warrantyMonths" label={t("catalog.editor.warrantyMonths")}>
              <Input type="number" min={0} {...form.register("warrantyMonths")} />
            </Field>
          </fieldset>
        )}

        <Button type="submit" disabled={pending}>
          {pending ? t("catalog.common.saving") : t("catalog.common.save")}
        </Button>
      </form>
    </Form>
  );
}
