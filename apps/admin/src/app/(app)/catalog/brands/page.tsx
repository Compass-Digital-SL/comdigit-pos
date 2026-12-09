"use client";

import { type Brand, CreateBrand } from "@comdigit/contracts";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

export default function BrandsPage() {
  const t = useTranslations();
  const columns: ColumnDef<Brand, unknown>[] = [
    { accessorKey: "code", header: () => t("catalog.common.code") },
    { accessorKey: "name", header: () => t("catalog.common.name") },
  ];
  return (
    <ResourceManager<Brand, typeof CreateBrand>
      resourceId="brand"
      title={t("catalog.tabs.brands")}
      listPath="/catalog/brands"
      selectRows={(d) => (d as { brands: Brand[] }).brands}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/catalog/brands"
      itemPath="/catalog/brands/{id}"
      archive={{ method: "DELETE", path: "/catalog/brands/{id}" }}
      schema={CreateBrand}
      defaults={(row) => ({ code: row?.code ?? "", name: row?.name ?? "" })}
      renderFields={() => (
        <>
          <TextField name="code" label={t("catalog.common.code")} autoFocus />
          <TextField name="name" label={t("catalog.common.name")} />
        </>
      )}
    />
  );
}
