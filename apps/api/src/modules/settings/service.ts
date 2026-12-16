/**
 * The `settings` module service (T10) — the licence, module enablement and the
 * hierarchical settings. It is the single place that decides, for a tenant:
 * which modules are licensed (from the installed Ed25519-signed licence, or demo
 * mode when none), which are enabled, and what a module's effective settings
 * are across the platform→tenant→location→terminal hierarchy. The route guard
 * and `/me/capabilities` read from here; the admin routes install the licence
 * and toggle modules and settings.
 *
 * This file is the module's service surface; the code lives in:
 * - `cache.ts`        per-tenant licensing/settings caches + invalidation
 * - `licensing.ts`    licence status/install, module guard, licence limits
 * - `module-state.ts` list/enable/disable modules with dependency checks
 * - `settings.ts`     resolve/get/set hierarchical settings
 * - `capabilities.ts` `/me/capabilities`
 */
export { _clearSettingsCaches, invalidateTenant } from "./cache.js";
export { myCapabilities } from "./capabilities.js";
export {
  assertCreateWithinLicence,
  assertModuleAvailable,
  getLicenceStatus,
  installLicence,
  isModuleEnabled,
  licensingSnapshot,
  ModuleDisabledError,
  ModuleNotLicensedError,
} from "./licensing.js";
export { disableModule, enableModule, listModules } from "./module-state.js";
export { getSettings, resolveSettings, setSettings } from "./settings.js";
