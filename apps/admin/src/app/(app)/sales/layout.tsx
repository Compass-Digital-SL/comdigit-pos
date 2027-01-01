import type { ReactNode } from "react";
import { type SectionTab, SectionTabs } from "../../../components/section-tabs";

export const dynamic = "force-dynamic";

const TABS: readonly SectionTab[] = [
  { id: "sales", href: "/sales", labelKey: "shifts.tabs.sales" },
  {
    id: "shifts",
    href: "/sales/shifts",
    labelKey: "shifts.tabs.shifts",
    permission: "shift.read",
  },
  {
    id: "cash",
    href: "/sales/cash-movements",
    labelKey: "shifts.tabs.cash",
    permission: "shift.read",
  },
];

/** The sales section: a tab bar (sales / shifts / cash movements), then the screen. */
export default function SalesLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <SectionTabs section="sales" titleKey="admin.nav.sales" tabs={TABS} />
      {children}
    </div>
  );
}
