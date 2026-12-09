"use client";

import { CreateTaxClass, type TaxClass } from "@comdigit/contracts";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

export default function TaxClassesPage() {
  const t = useTranslations();
  const columns: ColumnDef<TaxClass, unknown>[] = [
    { accessorKey: "code", header: () => t("catalog.common.code") },
    { accessorKey: "name", header: () => t("catalog.common.name") },
  ];
  return (
    <ResourceManager<TaxClass, typeof CreateTaxClass>
      resourceId="tax-class"
      title={t("catalog.tabs.taxClasses")}
      listPath="/catalog/tax-classes"
      selectRows={(d) => (d as { taxClasses: TaxClass[] }).taxClasses}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/catalog/tax-classes"
      itemPath="/catalog/tax-classes/{id}"
      archive={{ method: "DELETE", path: "/catalog/tax-classes/{id}" }}
      schema={CreateTaxClass}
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
