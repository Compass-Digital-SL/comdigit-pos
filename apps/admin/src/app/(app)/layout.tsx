import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { getCapabilities, getLocations, UnauthenticatedError } from "../../lib/api";
import { buildNavItems, buildSettingsSections } from "../../lib/nav";
import { AppProviders } from "./app-providers";
import { AppShell } from "./shell";

export const dynamic = "force-dynamic";

/**
 * The authenticated app shell. Capabilities drive the navigation (CLAUDE.md §3:
 * UI navigation reads from the licence/modules), so this is fetched server-side
 * for the first paint; an unauthenticated caller is bounced to sign-in.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  let caps: Awaited<ReturnType<typeof getCapabilities>>;
  try {
    caps = await getCapabilities();
  } catch (error) {
    if (error instanceof UnauthenticatedError) redirect("/signin");
    throw error;
  }

  const [locations, t] = await Promise.all([getLocations(), getTranslations()]);
  const navItems = buildNavItems(caps, (key) => t(key));
  const settingsSections = buildSettingsSections(caps, (key) => t(key));

  return (
    <AppProviders>
      <AppShell
        navItems={navItems}
        settingsSections={settingsSections}
        locations={locations}
        activeLocationId={caps.locationId}
        serviceStatus={caps.serviceStatus}
      >
        {children}
      </AppShell>
    </AppProviders>
  );
}
