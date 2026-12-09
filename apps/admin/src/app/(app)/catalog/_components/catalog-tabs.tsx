"use client";

import { useRegisterCommand } from "@comdigit/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** The catalog sub-sections. Each is also registered as a `Ctrl+K` command. */
const TABS = [
  { id: "products", href: "/catalog", labelKey: "catalog.tabs.products" },
  { id: "categories", href: "/catalog/categories", labelKey: "catalog.tabs.categories" },
  { id: "brands", href: "/catalog/brands", labelKey: "catalog.tabs.brands" },
  { id: "units", href: "/catalog/units", labelKey: "catalog.tabs.units" },
  { id: "tax-classes", href: "/catalog/tax-classes", labelKey: "catalog.tabs.taxClasses" },
  { id: "price-levels", href: "/catalog/price-levels", labelKey: "catalog.tabs.priceLevels" },
  { id: "custom-fields", href: "/catalog/custom-fields", labelKey: "catalog.tabs.customFields" },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/catalog")
    return pathname === "/catalog" || pathname.startsWith("/catalog/products");
  return pathname.startsWith(href);
}

/** Phone-oriented catalog actions: reachable as `Ctrl+K` commands everywhere in the section. */
const COMMANDS = [
  { id: "quick-add", href: "/catalog/quick-add", labelKey: "catalog.quickAdd.title" },
  { id: "lookup", href: "/catalog/lookup", labelKey: "catalog.lookup.title" },
] as const;

export function CatalogTabs() {
  const t = useTranslations();
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("catalog.title")}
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
      {COMMANDS.map((cmd) => (
        <CommandOnly key={cmd.id} id={cmd.id} href={cmd.href} label={t(cmd.labelKey)} />
      ))}
    </nav>
  );
}

/** Registers a catalog action as a `Ctrl+K` command without rendering a tab. */
function CommandOnly({ id, href, label }: { id: string; href: string; label: string }) {
  const router = useRouter();
  useRegisterCommand(
    {
      id: `catalog.${id}`,
      label: `Catalog: ${label}`,
      group: "Catalog",
      keywords: ["catalog", id, "phone"],
      run: () => router.push(href),
    },
    [id, label, href, router],
  );
  return null;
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
      id: `catalog.${id}`,
      label: `Catalog: ${label}`,
      group: "Catalog",
      keywords: ["catalog", id],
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
