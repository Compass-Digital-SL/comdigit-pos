import type { ReactNode } from "react";
import { CatalogTabs } from "./_components/catalog-tabs";

export const dynamic = "force-dynamic";

/** The catalog section: a tab bar across the sub-sections, then the active screen. */
export default function CatalogLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <CatalogTabs />
      {children}
    </div>
  );
}
