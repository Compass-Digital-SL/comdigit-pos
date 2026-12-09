"use client";

import { CreatePriceLevel, type PriceLevel } from "@comdigit/contracts";
import type { ColumnDef } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { TextField } from "../_components/fields";
import { ResourceManager } from "../_components/resource-manager";

export default function PriceLevelsPage() {
  const t = useTranslations();
  const columns: ColumnDef<PriceLevel, unknown>[] = [
    { accessorKey: "code", header: () => t("catalog.common.code") },
    { accessorKey: "name", header: () => t("catalog.common.name") },
  ];
  return (
    <ResourceManager<PriceLevel, typeof CreatePriceLevel>
      resourceId="price-level"
      title={t("catalog.tabs.priceLevels")}
      listPath="/pricing/price-levels"
      selectRows={(d) => (d as { priceLevels: PriceLevel[] }).priceLevels}
      columns={columns}
      rowId={(r) => r.id}
      rowIsArchived={(r) => r.archivedAt !== null}
      createPath="/pricing/price-levels"
      itemPath="/pricing/price-levels/{id}"
      archive={{ method: "POST", path: "/pricing/price-levels/{id}/archive" }}
      schema={CreatePriceLevel}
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
