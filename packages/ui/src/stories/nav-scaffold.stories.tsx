import type { Story } from "@ladle/react";
import { useState } from "react";
import { NavScaffold } from "../layout/nav-scaffold.js";

const items = [
  { id: "dash", label: "Dashboard" },
  { id: "catalog", label: "Catalog" },
  { id: "inventory", label: "Inventory" },
  { id: "sales", label: "Sales" },
  { id: "reports", label: "Reports" },
];

export default { title: "Layout / NavScaffold" };

/** Sidebar on tablet/desktop, bottom nav on phone — resize the preview to see it switch. */
export const Responsive: Story = () => {
  const [active, setActive] = useState("dash");
  return (
    <div className="min-h-64">
      <NavScaffold
        items={items.map((i) => ({ ...i, onSelect: () => setActive(i.id) }))}
        activeId={active}
        label="Primary navigation"
      />
    </div>
  );
};
