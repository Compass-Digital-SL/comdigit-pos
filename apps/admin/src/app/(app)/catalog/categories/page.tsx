"use client";

import type { Category } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { type CategoryRow, toTreeOrder } from "../../../../lib/catalog-tree";
import { CheckboxField, SelectField, TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

type CategoriesResponse = { categories: Category[] };

/** UI schema: the parent select may be "" (root); converted to null in `toBody`. */
const UiCategory = z.object({
  parentId: z.string().optional(),
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  isMedicine: z.boolean().optional(),
});

function ParentSelect({ label, rootLabel }: { label: string; rootLabel: string }) {
  const list = useApiQuery({ path: "/catalog/categories" });
  const categories = (list.data as CategoriesResponse | undefined)?.categories ?? [];
  return (
    <SelectField
      name="parentId"
      label={label}
      placeholder={rootLabel}
      options={categories.map((c) => ({ value: c.id, label: c.name }))}
    />
  );
}

export default function CategoriesPage() {
  const t = useTranslations();
  const columns: ColumnDef<CategoryRow, unknown>[] = [
    {
      id: "name",
      header: () => t("catalog.common.name"),
      cell: ({ row }) => (
        <span style={{ paddingInlineStart: `${row.original.depth * 16}px` }}>
          {row.original.name}
        </span>
      ),
    },
    { accessorKey: "code", header: () => t("catalog.common.code") },
    {
      id: "isMedicine",
      header: () => t("catalog.category.isMedicine"),
      cell: ({ row }) => (row.original.isMedicine ? "✓" : ""),
    },
  ];
  return (
    <ResourceManager<CategoryRow, typeof UiCategory>
      resourceId="category"
      title={t("catalog.tabs.categories")}
      listPath="/catalog/categories"
      selectRows={(d) => toTreeOrder((d as CategoriesResponse).categories)}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/catalog/categories"
      itemPath="/catalog/categories/{id}"
      archive={{ method: "DELETE", path: "/catalog/categories/{id}" }}
      schema={UiCategory}
      defaults={(row) => ({
        parentId: row?.parentId ?? "",
        code: row?.code ?? "",
        name: row?.name ?? "",
        isMedicine: row?.isMedicine ?? false,
      })}
      toBody={(v) => ({
        parentId: v.parentId ? v.parentId : null,
        code: v.code,
        name: v.name,
        isMedicine: v.isMedicine ?? false,
      })}
      renderFields={() => (
        <>
          <TextField name="code" label={t("catalog.common.code")} autoFocus />
          <TextField name="name" label={t("catalog.common.name")} />
          <ParentSelect
            label={t("catalog.category.parent")}
            rootLabel={t("catalog.category.root")}
          />
          <CheckboxField name="isMedicine" label={t("catalog.category.isMedicine")} />
        </>
      )}
    />
  );
}
