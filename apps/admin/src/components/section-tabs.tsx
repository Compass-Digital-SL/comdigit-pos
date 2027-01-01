"use client";

import { useRegisterCommand } from "@comdigit/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCapabilities } from "../lib/capabilities";

export interface SectionTab {
  readonly id: string;
  readonly href: string;
  readonly labelKey: string;
  /** Hide the tab from a member without this permission. */
  readonly permission?: string;
}

/**
 * A section's tab bar. The first tab is the section root and matches exactly; the
 * others match their sub-pages too. Each tab is also a `Ctrl+K` command.
 */
export function SectionTabs({
  section,
  titleKey,
  tabs,
}: {
  section: string;
  titleKey: string;
  tabs: readonly SectionTab[];
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const { can } = useCapabilities();
  const root = tabs[0]?.href;
  const visible = tabs.filter((tab) => !tab.permission || can(tab.permission));
  return (
    <nav
      aria-label={t(titleKey)}
      className="mb-4 flex gap-1 overflow-x-auto border-b border-border print:hidden"
    >
      {visible.map((tab) => (
        <TabLink
          key={tab.id}
          commandId={`${section}.${tab.id}`}
          group={t(titleKey)}
          href={tab.href}
          label={t(tab.labelKey)}
          active={tab.href === root ? pathname === tab.href : pathname.startsWith(tab.href)}
        />
      ))}
    </nav>
  );
}

function TabLink({
  commandId,
  group,
  href,
  label,
  active,
}: {
  commandId: string;
  group: string;
  href: string;
  label: string;
  active: boolean;
}) {
  const router = useRouter();
  useRegisterCommand(
    {
      id: commandId,
      label: `${group}: ${label}`,
      group,
      keywords: commandId.split("."),
      run: () => router.push(href),
    },
    [commandId, group, label, href, router],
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
