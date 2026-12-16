import type { ListModulesResponse, ModuleStateDto } from "@comdigit/contracts";
import {
  dependentsOf,
  getModule,
  isLicensableModule,
  isModuleLicensed,
  MODULES,
  missingDependencies,
} from "@comdigit/modules";
import { ApiError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { invalidateTenant, type LicensingSnapshot } from "./cache.js";
import { enabledModuleIds, licensingSnapshot, ModuleNotLicensedError } from "./licensing.js";

/** Module enablement for a tenant (T10): list, enable, disable with dependency checks. */

function moduleStateDto(id: string, snapshot: LicensingSnapshot): ModuleStateDto {
  const mod = getModule(id);
  if (!mod) throw new Error(`unknown module '${id}'`);
  const licensed = isModuleLicensed(snapshot.effective.payload, id);
  const enabled = !mod.licensable || (licensed && !snapshot.disabled.has(id));
  return {
    id: mod.id,
    label: mod.label,
    licensable: mod.licensable,
    licensed: mod.licensable ? licensed : true,
    enabled,
    dependsOn: [...mod.dependsOn],
  };
}

/** GET /modules — every module's licensed/enabled state for the tenant. */
export async function listModules(ctx: RouteContext): Promise<ListModulesResponse> {
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  return { modules: MODULES.map((m) => moduleStateDto(m.id, snapshot)) };
}

/**
 * POST /modules/:id/enable — enable a licensable module. The module must be
 * licensed and every dependency must already be enabled (acceptance: enabling a
 * module whose dependency is off fails clearly). Audited; cache invalidated.
 */
export async function enableModule(ctx: RouteContext, id: string): Promise<ModuleStateDto> {
  const mod = assertLicensable(id);
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  if (!isModuleLicensed(snapshot.effective.payload, id)) throw new ModuleNotLicensedError(id);

  const enabled = enabledModuleIds(snapshot);
  const missing = missingDependencies(id, enabled).filter((dep) => isLicensableModule(dep));
  if (missing.length > 0) {
    throw new ApiError({
      status: 409,
      code: "module-dependency-unmet",
      title: "Conflict",
      detail: `Enable ${missing.join(", ")} first — '${id}' depends on ${mod.dependsOn.join(", ")}.`,
    });
  }
  await setModuleState(ctx, id, true);
  return afterModuleWrite(ctx, id, "module.enabled");
}

/**
 * POST /modules/:id/disable — disable a licensable module. No enabled module may
 * depend on it (we would otherwise leave a dependant without its dependency).
 * Audited; cache invalidated.
 */
export async function disableModule(ctx: RouteContext, id: string): Promise<ModuleStateDto> {
  assertLicensable(id);
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  const enabled = enabledModuleIds(snapshot);
  const blockers = dependentsOf(id, enabled);
  if (blockers.length > 0) {
    throw new ApiError({
      status: 409,
      code: "module-has-dependents",
      title: "Conflict",
      detail: `Disable ${blockers.join(", ")} first — they depend on '${id}'.`,
    });
  }
  await setModuleState(ctx, id, false);
  return afterModuleWrite(ctx, id, "module.disabled");
}

function assertLicensable(id: string) {
  const mod = getModule(id);
  if (!mod) {
    throw new ApiError({
      status: 404,
      code: "not-found",
      title: "Not Found",
      detail: `unknown module '${id}'`,
    });
  }
  if (!mod.licensable) {
    throw new ApiError({
      status: 409,
      code: "module-always-on",
      title: "Conflict",
      detail: `The '${id}' module is always on and cannot be toggled.`,
    });
  }
  return mod;
}

async function setModuleState(ctx: RouteContext, id: string, enabled: boolean): Promise<void> {
  await ctx.tx`
    insert into tenant_modules (tenant_id, module_id, enabled)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${id}, ${enabled})
    on conflict (tenant_id, module_id)
    do update set enabled = excluded.enabled, updated_at = now()
  `;
}

async function afterModuleWrite(
  ctx: RouteContext,
  id: string,
  action: string,
): Promise<ModuleStateDto> {
  await record(ctx.tx, ctx.tenantId, {
    action,
    entityType: "module",
    entityId: id,
    actorUserId: ctx.userId ?? null,
    afterSummary: { moduleId: id },
    ip: ctx.request.ip,
  });
  invalidateTenant(ctx.tenantId);
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  return moduleStateDto(id, snapshot);
}
