import type { CapabilitiesResponse } from "@comdigit/contracts";
import { assignablePermissionKeys, getModule, platformDefaults } from "@comdigit/modules";
import { maySetDefaultPrices } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { enabledModuleIds, licensingSnapshot } from "./licensing.js";
import { resolveSettings } from "./settings.js";

/** GET /me/capabilities — everything the UI/POS needs to render in one call. */
export async function myCapabilities(
  ctx: RouteContext,
  terminalId: string | null = null,
): Promise<CapabilitiesResponse> {
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  const enabled = enabledModuleIds(snapshot);
  const access = ctx.access;
  const isPlatformAdmin = access?.isPlatformAdmin ?? false;

  // Resolved key settings for each enabled module (platform defaults when unset).
  const settings: Record<string, Record<string, unknown>> = {};
  for (const id of enabled) {
    const mod = getModule(id);
    if (!mod) continue;
    // Only modules that actually declare settings are worth returning.
    const defaults = platformDefaults(id) as Record<string, unknown>;
    if (Object.keys(defaults).length === 0) continue;
    settings[id] = await resolveSettings(ctx, id, terminalId);
  }

  const limits = snapshot.effective.payload.limits;
  return {
    userId: ctx.userId ?? null,
    tenantId: ctx.tenantId,
    locationId: ctx.locationId ?? null,
    isPlatformAdmin,
    // A Compass platform admin holds every permission implicitly and has no
    // discount ceiling — mirror /me/permissions (access.myPermissions) so both
    // self-service endpoints agree for the same caller.
    permissions: isPlatformAdmin
      ? assignablePermissionKeys().sort()
      : [...(access?.permissions ?? [])].sort(),
    discountLimits: isPlatformAdmin
      ? { maxLinePpm: 1_000_000, maxOrderPpm: 1_000_000, maxLineAmountMinor: null }
      : (access?.discountLimits ?? { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null }),
    canSetDefaultPrices: await maySetDefaultPrices(ctx, "catalog.manage"),
    modules: [...enabled].sort(),
    limits,
    serviceStatus: snapshot.effective.serviceStatus,
    settings,
  };
}
