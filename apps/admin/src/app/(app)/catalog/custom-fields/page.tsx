"use client";

import type { CustomFieldDef } from "@comdigit/contracts";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { CheckboxField, SelectField, TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

/**
 * A UI-shaped schema: `options` is edited as a comma-separated string and split
 * into an array in `toBody`. Mirrors the API's `CreateCustomFieldDef`.
 */
const UiCustomField = z.object({
  entity: z.enum(["product", "variant"]),
  key: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "key must be an identifier"),
  label: z.string().min(1).max(200),
  fieldType: z.enum(["text", "number", "boolean", "select", "date"]),
  optionsText: z.string().optional(),
  required: z.boolean().optional(),
});

export default function CustomFieldsPage() {
  const t = useTranslations();
  const columns: ColumnDef<CustomFieldDef, unknown>[] = [
    { accessorKey: "label", header: () => t("catalog.customField.label") },
    { accessorKey: "key", header: () => t("catalog.customField.key") },
    { accessorKey: "entity", header: () => t("catalog.customField.entity") },
    { accessorKey: "fieldType", header: () => t("catalog.customField.type") },
  ];
  return (
    <ResourceManager<CustomFieldDef, typeof UiCustomField>
      resourceId="custom-field"
      title={t("catalog.tabs.customFields")}
      listPath="/catalog/custom-fields"
      selectRows={(d) => (d as { defs: CustomFieldDef[] }).defs}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/catalog/custom-fields"
      itemPath="/catalog/custom-fields/{id}"
      archive={{ method: "DELETE", path: "/catalog/custom-fields/{id}" }}
      schema={UiCustomField}
      defaults={(row) => ({
        entity: row?.entity ?? "product",
        key: row?.key ?? "",
        label: row?.label ?? "",
        fieldType: row?.fieldType ?? "text",
        optionsText: row?.options.join(", ") ?? "",
        required: row?.required ?? false,
      })}
      toBody={(v) => ({
        entity: v.entity,
        key: v.key,
        label: v.label,
        fieldType: v.fieldType,
        options: v.optionsText?.trim()
          ? v.optionsText
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
        required: v.required ?? false,
      })}
      renderFields={() => (
        <>
          <SelectField
            name="entity"
            label={t("catalog.customField.entity")}
            options={[
              { value: "product", label: t("catalog.editor.general") },
              { value: "variant", label: t("catalog.editor.variants") },
            ]}
          />
          <TextField name="key" label={t("catalog.customField.key")} autoFocus />
          <TextField name="label" label={t("catalog.customField.label")} />
          <SelectField
            name="fieldType"
            label={t("catalog.customField.type")}
            options={["text", "number", "boolean", "select", "date"].map((v) => ({
              value: v,
              label: v,
            }))}
          />
          <TextField name="optionsText" label={t("catalog.customField.options")} />
          <CheckboxField name="required" label={t("catalog.customField.required")} />
        </>
      )}
    />
  );
}
