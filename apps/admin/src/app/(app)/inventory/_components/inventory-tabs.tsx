"use client";

import { useRegisterCommand } from "@comdigit/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** The inventory sub-sections. Each is also a `Ctrl+K` command. */
const TABS = [
  { id: "levels", href: "/inventory", labelKey: "inventory.tabs.levels" },
  { id: "transfers", href: "/inventory/transfers", labelKey: "inventory.tabs.transfers" },
  { id: "stock-takes", href: "/inventory/stock-takes", labelKey: "inventory.tabs.stockTakes" },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/inventory") return pathname === "/inventory";
  return pathname.startsWith(href);
}

export function InventoryTabs() {
  const t = useTranslations();
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("inventory.title")}
      className="mb-4 flex gap-1 overflow-x-auto border-b border-border"
    >
      {TABS.map((tab) => (
        <TabLink
          key={tab.id}
          id={tab.id}
          href={tab.href}
          label={t(tab.labelKey)}
          active={isActive(pathname, tab.href)}
        />
      ))}
    </nav>
  );
}

function TabLink({
  id,
  href,
  label,
  active,
}: {
  id: string;
  href: string;
  label: string;
  active: boolean;
}) {
  const router = useRouter();
  useRegisterCommand(
    {
      id: `inventory.${id}`,
      label: `Inventory: ${label}`,
      group: "Inventory",
      keywords: ["inventory", "stock", id],
      run: () => router.push(href),
    },
    [id, label, href, router],
  );
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
    </Link>
  );
}
