"use client";

import { Button } from "@comdigit/ui";
import { useTranslations } from "next-intl";

/** Triggers the browser print dialog (print → PDF). Hidden when printing. */
export function PrintButton() {
  const t = useTranslations();
  return (
    <Button type="button" className="print:hidden" onClick={() => window.print()}>
      {t("inventory.transfers.note")}
    </Button>
  );
}
