/**
 * The `settings` module (T10) — licence, module enablement and hierarchical
 * settings. Public surface only; other modules import from here, never from
 * `./service.js` internals. `assertModuleAvailable` is the guard's module check
 * (wired in register-routes), and `assertCreateWithinLicence` is the limit gate
 * other modules call before creating a limited resource (tenancy, and later the
 * user/membership path).
 */
export { settingsRoutes } from "./routes.js";
export {
  _clearSettingsCaches,
  assertCreateWithinLicence,
  assertModuleAvailable,
  disableModule,
  enableModule,
  getLicenceStatus,
  getSettings,
  installLicence,
  invalidateTenant,
  isModuleEnabled,
  licensingSnapshot,
  listModules,
  ModuleDisabledError,
  ModuleNotLicensedError,
  myCapabilities,
  resolveSettings,
  setSettings,
} from "./service.js";
