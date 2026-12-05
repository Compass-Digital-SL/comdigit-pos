import {
  CapabilitiesResponse,
  InstallLicenceBody,
  LicenceStatusResponse,
  ListModulesResponse,
  ModuleActionResponse,
  ModuleParams,
  SetSettingsBody,
  SettingsModuleParams,
  SettingsResponse,
} from "@comdigit/contracts";
import type { FastifyRequest } from "fastify";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import {
  disableModule,
  enableModule,
  getLicenceStatus,
  getSettings,
  installLicence,
  listModules,
  myCapabilities,
  setSettings,
} from "./service.js";

/**
 * The `settings` module routes (T10): the licence (status + install), module
 * enablement, the settings hierarchy and the `/me/capabilities` aggregate.
 *
 * - The licence and module/settings admin routes are in the always-on `settings`
 *   module, so the module guard never gates them; they require `settings.read`
 *   (view) or `settings.manage` (change). Installing the licence requires
 *   `licence.install`, which no tenant role holds — only a Compass platform
 *   admin (who bypasses the guard), matching ADR-0010's "platform role".
 * - `/me/capabilities` is in the `access` module and self-service
 *   (`access.me.read`), so any authenticated member can read what they can do.
 */

/** Read the optional `x-terminal-id` header (the terminal settings scope). */
function terminalId(request: FastifyRequest): string | null {
  const raw = request.headers["x-terminal-id"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && value.trim() !== "" ? value : null;
}

const getLicenceRoute = defineRoute({
  method: "GET",
  url: "/licence",
  module: "settings",
  permission: "settings.read",
  rateClass: "read",
  summary: "The current licence status (demo mode when none installed).",
  schema: { response: LicenceStatusResponse },
  handler: async (ctx) => getLicenceStatus(ctx),
});

const installLicenceRoute = defineRoute({
  method: "POST",
  url: "/licence",
  module: "settings",
  permission: "licence.install",
  rateClass: "write",
  summary: "Install or replace the signed licence (platform role; verified offline).",
  schema: { body: InstallLicenceBody, response: LicenceStatusResponse },
  handler: async (ctx, input) => installLicence(ctx, input.body),
});

const listModulesRoute = defineRoute({
  method: "GET",
  url: "/modules",
  module: "settings",
  permission: "settings.read",
  rateClass: "read",
  summary: "Every module's licensed/enabled state for the tenant.",
  schema: { response: ListModulesResponse },
  handler: async (ctx) => listModules(ctx),
});

const enableModuleRoute = defineRoute({
  method: "POST",
  url: "/modules/:id/enable",
  module: "settings",
  permission: "settings.manage",
  rateClass: "write",
  summary: "Enable a licensable module (must be licensed; dependencies must be enabled).",
  schema: { params: ModuleParams, response: ModuleActionResponse },
  handler: async (ctx, input) => ({ module: await enableModule(ctx, input.params.id) }),
});

const disableModuleRoute = defineRoute({
  method: "POST",
  url: "/modules/:id/disable",
  module: "settings",
  permission: "settings.manage",
  rateClass: "write",
  summary: "Disable a licensable module (no enabled module may depend on it).",
  schema: { params: ModuleParams, response: ModuleActionResponse },
  handler: async (ctx, input) => ({ module: await disableModule(ctx, input.params.id) }),
});

const getSettingsRoute = defineRoute({
  method: "GET",
  url: "/settings/:module",
  module: "settings",
  permission: "settings.read",
  rateClass: "read",
  summary:
    "Resolved settings for a module at the request's scope (platform→tenant→location→terminal).",
  schema: { params: SettingsModuleParams, response: SettingsResponse },
  handler: async (ctx, input) => getSettings(ctx, input.params.module, terminalId(ctx.request)),
});

const setSettingsRoute = defineRoute({
  method: "PUT",
  url: "/settings/:module",
  module: "settings",
  permission: "settings.manage",
  rateClass: "write",
  summary: "Store a settings override at a scope (validated against the module schema).",
  schema: { params: SettingsModuleParams, body: SetSettingsBody, response: SettingsResponse },
  handler: async (ctx, input) => setSettings(ctx, input.params.module, input.body),
});

const capabilitiesRoute = defineRoute({
  method: "GET",
  url: "/me/capabilities",
  module: "access",
  permission: "access.me.read",
  rateClass: "read",
  summary: "The authenticated member's modules, permissions, limits and key settings.",
  schema: { response: CapabilitiesResponse },
  handler: async (ctx) => myCapabilities(ctx, terminalId(ctx.request)),
});

export const settingsRoutes: AnyRouteDef[] = [
  getLicenceRoute,
  installLicenceRoute,
  listModulesRoute,
  enableModuleRoute,
  disableModuleRoute,
  getSettingsRoute,
  setSettingsRoute,
  capabilitiesRoute,
] as AnyRouteDef[];
