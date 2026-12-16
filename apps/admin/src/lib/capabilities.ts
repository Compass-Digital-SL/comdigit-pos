"use client";

import type { CapabilitiesResponse } from "@comdigit/contracts";
import { useApiQuery } from "@comdigit/sdk/react";

/**
 * Client-side read of the signed-in member's capabilities. Feature fields are
 * shown only for enabled modules (CLAUDE.md §3: "Feature availability is checked
 * in … UI navigation, POS feature registry"; T15 AC: "Fields appear only for
 * enabled modules"). Server Components read `getCapabilities()` from `lib/api`;
 * this is the client equivalent for interactive editor screens.
 */
export function useCapabilities() {
  const query = useApiQuery<CapabilitiesResponse>(
    { path: "/me/capabilities" },
    { staleTime: 60_000 },
  );
  const caps = query.data;
  const hasModule = (id: string): boolean => caps?.modules.includes(id) ?? false;
  const can = (permission: string): boolean =>
    caps?.isPlatformAdmin === true || (caps?.permissions.includes(permission) ?? false);
  return { caps, hasModule, can, isLoading: query.isLoading };
}
