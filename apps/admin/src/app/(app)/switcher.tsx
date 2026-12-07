"use client";

import type { Location } from "@comdigit/contracts";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { LOCATION_COOKIE } from "../../lib/constants";

/**
 * Tenant/location switcher. The business (tenant) is fixed per session; the
 * member picks which location they are acting at. The choice is stored in the
 * `comdigit-location` cookie and the server data is refetched so capabilities
 * and nav re-resolve for that location.
 */
export function LocationSwitcher({
  locations,
  activeLocationId,
}: {
  locations: Location[];
  activeLocationId: string | null;
}) {
  const t = useTranslations("admin");
  const router = useRouter();
  const selectId = useId();

  if (locations.length === 0) return null;

  function onChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const id = event.target.value;
    // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not available on the low-end Android/WebView targets (performance-budgets.md reference phone); a plain, escaped cookie is the portable choice
    document.cookie = `${LOCATION_COOKIE}=${encodeURIComponent(id)}; path=/; max-age=31536000; SameSite=Lax`;
    router.refresh();
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={selectId} className="text-xs text-muted-foreground">
        {t("switcher.location")}
      </label>
      <select
        id={selectId}
        className="rounded-md border border-input bg-background px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        defaultValue={activeLocationId ?? locations[0]?.id}
        onChange={onChange}
      >
        {locations.map((location) => (
          <option key={location.id} value={location.id}>
            {location.code} — {location.name}
          </option>
        ))}
      </select>
    </div>
  );
}
