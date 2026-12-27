import type { CapabilitiesResponse } from "@comdigit/contracts";

/**
 * Where a new base price goes for the signed-in member: `{}` is the default price
 * every location uses, `{ locationId }` a price at the active location for a role
 * limited to it, and `null` means the API would refuse either.
 */
export function newPriceScope(
  caps: Pick<
    CapabilitiesResponse,
    "canSetDefaultPrices" | "isPlatformAdmin" | "locationId" | "modules" | "permissions"
  >,
): { locationId?: string } | null {
  if (!caps.isPlatformAdmin && !caps.permissions.includes("catalog.manage")) return null;
  if (caps.canSetDefaultPrices) return {};
  if (caps.locationId && caps.modules.includes("multi-location")) {
    return { locationId: caps.locationId };
  }
  return null;
}
