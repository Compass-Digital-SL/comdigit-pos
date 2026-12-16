"use client";

import type { Product } from "@comdigit/contracts";
import { useApiMutation, useQueryClient } from "@comdigit/sdk/react";
import { Button, Input, MoneyInput, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { problemMessage } from "../../../../../lib/problem";

/** Pharmacy attributes (shown only when the `pharmacy` module is enabled). */
export function PharmacyTab({ product }: { product: Product }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const ph = product.pharmacy;

  const [genericName, setGenericName] = useState(ph?.genericName ?? "");
  const [strength, setStrength] = useState(ph?.strength ?? "");
  const [dosageForm, setDosageForm] = useState(ph?.dosageForm ?? "");
  const [packSize, setPackSize] = useState(ph?.packSize ?? "");
  const [nmra, setNmra] = useState(ph?.nmraRegistrationNo ?? "");
  const [mrp, setMrp] = useState<number | null>(ph?.mrp ?? null);

  const update = useApiMutation({ method: "PATCH", path: "/catalog/products/{id}" });

  function save() {
    const pharmacy = {
      genericName: genericName || null,
      strength: strength || null,
      dosageForm: dosageForm || null,
      packSize: packSize || null,
      nmraRegistrationNo: nmra || null,
      mrp: mrp ?? null,
    };
    update.mutate(
      { params: { id: product.id }, body: { pharmacy } },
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

  const field = (id: string, label: string, value: string, onChange: (v: string) => void) => (
    <label htmlFor={id} className="flex flex-col gap-1.5 text-sm">
      {label}
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <div className="max-w-xl space-y-4">
      {field("ph-generic", t("catalog.pharmacy.generic"), genericName, setGenericName)}
      {field("ph-strength", t("catalog.pharmacy.strength"), strength, setStrength)}
      {field("ph-dosage", t("catalog.pharmacy.dosageForm"), dosageForm, setDosageForm)}
      {field("ph-pack", t("catalog.pharmacy.packSize"), packSize, setPackSize)}
      {field("ph-nmra", t("catalog.pharmacy.nmra"), nmra, setNmra)}
      <label htmlFor="ph-mrp" className="flex flex-col gap-1.5 text-sm">
        {t("catalog.pharmacy.mrp")}
        <MoneyInput id="ph-mrp" value={mrp} onValueChange={setMrp} className="w-40" />
      </label>
      <Button type="button" onClick={save} disabled={update.isPending}>
        {update.isPending ? t("catalog.common.saving") : t("catalog.common.save")}
      </Button>
    </div>
  );
}
