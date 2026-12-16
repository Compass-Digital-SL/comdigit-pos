import type { EffectiveLicence } from "@comdigit/modules";

/**
 * Short per-tenant caches for the settings module: the licensing snapshot and
 * the per-module stored settings layers. They keep the route guard's
 * per-request cost near zero; every licence/module/settings write calls
 * {@link invalidateTenant}.
 */

export const CACHE_TTL_MS = 5_000;

export interface LicensingSnapshot {
  effective: EffectiveLicence;
  /** Licensable module ids explicitly disabled by the tenant. */
  disabled: Set<string>;
}

export interface StoredLayer {
  scope: "tenant" | "location" | "terminal";
  scopeId: string | null;
  values: Record<string, unknown>;
}

export const licensingCache = new Map<string, { expires: number; value: LicensingSnapshot }>();
export const settingsCache = new Map<string, { expires: number; value: StoredLayer[] }>();

/** Drop every cached entry for a tenant (called after any licence/module/settings write). */
export function invalidateTenant(tenantId: string): void {
  licensingCache.delete(tenantId);
  for (const key of settingsCache.keys()) {
    if (key.startsWith(`${tenantId}:`)) settingsCache.delete(key);
  }
}

/** Test seam: clear all caches. */
export function _clearSettingsCaches(): void {
  licensingCache.clear();
  settingsCache.clear();
}
