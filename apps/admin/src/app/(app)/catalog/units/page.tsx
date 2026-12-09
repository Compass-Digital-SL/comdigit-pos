"use client";

import { CreateUnit, type Unit } from "@comdigit/contracts";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { CheckboxField, TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

export default function UnitsPage() {
  const t = useTranslations();
  const columns: ColumnDef<Unit, unknown>[] = [
    { accessorKey: "code", header: () => t("catalog.common.code") },
    { accessorKey: "name", header: () => t("catalog.common.name") },
    {
      id: "allowsDecimal",
      header: () => t("catalog.unit.allowsDecimal"),
      cell: ({ row }) => (row.original.allowsDecimal ? "✓" : ""),
    },
  ];
  return (
    <ResourceManager<Unit, typeof CreateUnit>
      resourceId="unit"
      title={t("catalog.tabs.units")}
      listPath="/catalog/units"
      selectRows={(d) => (d as { units: Unit[] }).units}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/catalog/units"
      itemPath="/catalog/units/{id}"
      archive={{ method: "DELETE", path: "/catalog/units/{id}" }}
      schema={CreateUnit}
      defaults={(row) => ({
        code: row?.code ?? "",
        name: row?.name ?? "",
        allowsDecimal: row?.allowsDecimal ?? false,
      })}
      renderFields={() => (
        <>
          <TextField name="code" label={t("catalog.common.code")} autoFocus />
          <TextField name="name" label={t("catalog.common.name")} />
          <CheckboxField name="allowsDecimal" label={t("catalog.unit.allowsDecimal")} />
        </>
      )}
    />
  );
}
