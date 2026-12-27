import { z } from "zod";

/**
 * Modules, licence, settings and capabilities DTOs (T10), shared by the API and
 * its clients/SDK. The authoritative module registry, licence format and
 * settings schemas live in `@comdigit/modules`; these are the wire shapes the
 * admin/back office and POS exchange with the API. Kept free of
 * `@comdigit/modules` so the client bundle never pulls in the server crypto.
 */

// --- Licence ---------------------------------------------------------------

export const LicenceLimitsDto = z.object({
  /** `null` = unlimited. `terminals` counts desktop + phone together. */
  locations: z.number().int().nonnegative().nullable(),
  terminals: z.number().int().nonnegative().nullable(),
  users: z.number().int().nonnegative().nullable(),
});
export type LicenceLimitsDto = z.infer<typeof LicenceLimitsDto>;

export const ServiceStatusDto = z.enum(["ok", "support_expired"]);
export type ServiceStatusDto = z.infer<typeof ServiceStatusDto>;

/** The current licence status. `source: "demo"` means no licence is installed. */
export const LicenceStatusResponse = z.object({
  installed: z.boolean(),
  source: z.enum(["licence", "demo"]),
  customerId: z.string(),
  instanceId: z.string(),
  channel: z.enum(["staging", "beta", "stable", "security-only"]),
  /** Licensed licensable-module ids (always-on modules are implicit). */
  modules: z.array(z.string()),
  limits: LicenceLimitsDto,
  serviceUntil: z.string(),
  hostingUntil: z.string().nullable(),
  expiresAt: z.string(),
  serviceStatus: ServiceStatusDto,
});
export type LicenceStatusResponse = z.infer<typeof LicenceStatusResponse>;

/** Install/replace a signed licence (platform role). The payload is re-verified server-side. */
export const InstallLicenceBody = z.object({
  payload: z.record(z.string(), z.unknown()),
  /** Detached Ed25519 signature, base64url. */
  signature: z.string().min(1),
});
export type InstallLicenceBody = z.infer<typeof InstallLicenceBody>;

// --- Module states ---------------------------------------------------------

export const ModuleStateDto = z.object({
  id: z.string(),
  label: z.string(),
  /** Whether the module is gated by the licence (false = always-on spine). */
  licensable: z.boolean(),
  /** Licensed by the current licence (always true for always-on). */
  licensed: z.boolean(),
  /** Enabled for this tenant (licensed ∧ not disabled). Always true for always-on. */
  enabled: z.boolean(),
  dependsOn: z.array(z.string()),
});
export type ModuleStateDto = z.infer<typeof ModuleStateDto>;

export const ListModulesResponse = z.object({
  modules: z.array(ModuleStateDto),
});
export type ListModulesResponse = z.infer<typeof ListModulesResponse>;

export const ModuleParams = z.object({ id: z.string().min(1) });
export type ModuleParams = z.infer<typeof ModuleParams>;

export const ModuleActionResponse = z.object({ module: ModuleStateDto });
export type ModuleActionResponse = z.infer<typeof ModuleActionResponse>;

// --- Settings --------------------------------------------------------------

/** The scopes an admin may write (platform defaults come from the module schema). */
export const WritableSettingsScope = z.enum(["tenant", "location", "terminal"]);
export type WritableSettingsScope = z.infer<typeof WritableSettingsScope>;

export const SettingsModuleParams = z.object({ module: z.string().min(1) });
export type SettingsModuleParams = z.infer<typeof SettingsModuleParams>;

/** The resolved (effective) settings for a module at the request's scope. */
export const SettingsResponse = z.object({
  module: z.string(),
  values: z.record(z.string(), z.unknown()),
});
export type SettingsResponse = z.infer<typeof SettingsResponse>;

export const SetSettingsBody = z.object({
  scope: WritableSettingsScope,
  /** The location/terminal id the override applies to; null/omitted for tenant scope. */
  scopeId: z.string().nullable().default(null),
  /** The partial override (only the keys being set). Validated against the module schema. */
  values: z.record(z.string(), z.unknown()),
});
export type SetSettingsBody = z.infer<typeof SetSettingsBody>;

// --- Capabilities (/me/capabilities) ---------------------------------------

/**
 * What the authenticated member can do, for the UI and POS to render from in
 * one call: effective permissions and discount limits, the enabled modules
 * (always-on included), the licence limits and service status, and the key
 * resolved settings per enabled module at the request's scope.
 */
export const CapabilitiesResponse = z.object({
  userId: z.string().nullable(),
  tenantId: z.string(),
  locationId: z.string().nullable(),
  isPlatformAdmin: z.boolean(),
  permissions: z.array(z.string()),
  discountLimits: z.object({
    maxLinePpm: z.number().int(),
    maxOrderPpm: z.number().int(),
    maxLineAmountMinor: z.string().nullable(),
  }),
  /** May set prices that apply at every location (false for most location-scoped roles). */
  canSetDefaultPrices: z.boolean(),
  /** Enabled module ids (always-on + licensed-and-enabled). */
  modules: z.array(z.string()),
  limits: LicenceLimitsDto,
  serviceStatus: ServiceStatusDto,
  /** Resolved settings per enabled module (keyed by module id). */
  settings: z.record(z.string(), z.record(z.string(), z.unknown())),
});
export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponse>;
