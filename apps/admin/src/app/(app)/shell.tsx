"use client";

import type { Location, ServiceStatusDto } from "@comdigit/contracts";
import { CommandPalette, NavScaffold, useRegisterCommand } from "@comdigit/ui";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { ResolvedNavItem } from "../../lib/nav";
import { ImpersonationBanner } from "./impersonation-banner";
import { LocationSwitcher } from "./switcher";

interface AppShellProps {
  navItems: ResolvedNavItem[];
  settingsSections: ResolvedNavItem[];
  locations: Location[];
  activeLocationId: string | null;
  serviceStatus: ServiceStatusDto;
  children: ReactNode;
}

/**
 * The composed admin shell: a responsive {@link NavScaffold} (sidebar ↔ bottom
 * nav), the location switcher and sign-out in the header, and the `Ctrl+K`
 * command palette wired to the same capability-filtered nav — so every
 * navigable page is reachable by keyboard.
 */
export function AppShell({
  navItems,
  settingsSections,
  locations,
  activeLocationId,
  serviceStatus,
  children,
}: AppShellProps) {
  const t = useTranslations("admin");
  const pathname = usePathname();
  const activeId = navItems.find((item) => pathname.startsWith(item.href))?.id;

  return (
    <div className="flex min-h-dvh flex-col tablet:flex-row">
      {navItems.map((item) => (
        <NavCommand key={item.id} item={item} group={t("nav.group")} />
      ))}
      {settingsSections.map((item) => (
        <NavCommand key={item.id} item={item} group={t("nav.group")} />
      ))}
      <CommandPalette />

      <NavScaffold
        label={t("nav.aria")}
        items={navItems.map((item) => ({ id: item.id, label: item.label, href: item.href }))}
        {...(activeId ? { activeId } : {})}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-4 py-3">
          <LocationSwitcher locations={locations} activeLocationId={activeLocationId} />
          <div className="flex items-center gap-3">
            {serviceStatus === "support_expired" && (
              <span className="rounded bg-warning/20 px-2 py-1 text-xs text-foreground">
                {t("status.supportExpired")}
              </span>
            )}
            <SignOutButton label={t("signout")} />
          </div>
        </header>
        <ImpersonationBanner />
        <main className="flex-1 overflow-auto p-4 pb-24 tablet:pb-4">{children}</main>
      </div>
    </div>
  );
}

/** Registers one nav target as a `Ctrl+K` command (one hook per component). */
function NavCommand({ item, group }: { item: ResolvedNavItem; group: string }) {
  const router = useRouter();
  useRegisterCommand(
    {
      id: `nav.${item.id}`,
      label: item.label,
      group,
      keywords: [item.id],
      run: () => router.push(item.href),
    },
    [item.id, item.label, item.href, router],
  );
  return null;
}

function SignOutButton({ label }: { label: string }) {
  const router = useRouter();
  async function signOut() {
    await fetch("/bff/api/auth/sign-out", {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
    }).catch(() => undefined);
    router.push("/signin");
  }
  return (
    <button
      type="button"
      onClick={signOut}
      className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
    </button>
  );
}
