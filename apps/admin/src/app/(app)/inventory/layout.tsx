import type { ReactNode } from "react";
import { InventoryTabs } from "./_components/inventory-tabs";

export const dynamic = "force-dynamic";

/** The inventory section: a tab bar (levels / transfers / stock-takes), then the screen. */
export default function InventoryLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <InventoryTabs />
      {children}
    </div>
  );
}
