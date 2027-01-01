import { type SectionTab, SectionTabs } from "../../../../components/section-tabs";

const TABS: readonly SectionTab[] = [
  { id: "levels", href: "/inventory", labelKey: "inventory.tabs.levels" },
  { id: "transfers", href: "/inventory/transfers", labelKey: "inventory.tabs.transfers" },
  { id: "stock-takes", href: "/inventory/stock-takes", labelKey: "inventory.tabs.stockTakes" },
];

export function InventoryTabs() {
  return <SectionTabs section="inventory" titleKey="inventory.title" tabs={TABS} />;
}
