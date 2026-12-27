import type { SetSettingsBody, SettingsResponse } from "@comdigit/contracts";
import {
  isKnownModule,
  resolveModuleSettings,
  type SettingsLayers,
  validateSettingsOverride,
} from "@comdigit/modules";
import { ApiError } from "../../errors.js";
import { assertLocationAllowed, assertTerminalAllowed } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { CACHE_TTL_MS, invalidateTenant, type StoredLayer, settingsCache } from "./cache.js";

/** Hierarchical module settings (T10): platform → tenant → location → terminal. */

function assertSettingsModule(id: string) {
  if (!isKnownModule(id)) {
    throw new ApiError({
      status: 404,
      code: "not-found",
      title: "Not Found",
      detail: `unknown module '${id}'`,
    });
  }
}

/** The stored settings layers for a module (cached). */
async function storedLayers(ctx: RouteContext, moduleId: string): Promise<StoredLayer[]> {
  const key = `${ctx.tenantId}:${moduleId}`;
  const hit = settingsCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const rows = (await ctx.tx`
    select scope, scope_id, values from tenant_settings where module_id = ${moduleId}
  `) as unknown as { scope: StoredLayer["scope"]; scope_id: string | null; values: unknown }[];
  const value: StoredLayer[] = rows.map((r) => ({
    scope: r.scope,
    scopeId: r.scope_id,
    values: (r.values ?? {}) as Record<string, unknown>,
  }));
  settingsCache.set(key, { expires: Date.now() + CACHE_TTL_MS, value });
  return value;
}

/** Build the layered overrides for a request's scope from the stored rows. */
function layersForScope(
  stored: StoredLayer[],
  locationId: string | null,
  terminalId: string | null,
): SettingsLayers {
  const layers: SettingsLayers = {};
  for (const row of stored) {
    if (row.scope === "tenant") layers.tenant = row.values;
    else if (row.scope === "location" && row.scopeId === locationId) layers.location = row.values;
    else if (row.scope === "terminal" && row.scopeId === terminalId) layers.terminal = row.values;
  }
  return layers;
}

/** Resolve a module's effective settings at the given scope. */
export async function resolveSettings(
  ctx: RouteContext,
  moduleId: string,
  terminalId: string | null = null,
): Promise<Record<string, unknown>> {
  const stored = await storedLayers(ctx, moduleId);
  const layers = layersForScope(stored, ctx.locationId ?? null, terminalId);
  return resolveModuleSettings(moduleId, layers);
}

/** GET /settings/:module — the resolved settings for the request's scope. */
export async function getSettings(
  ctx: RouteContext,
  moduleId: string,
  terminalId: string | null = null,
): Promise<SettingsResponse> {
  assertSettingsModule(moduleId);
  if (terminalId) await assertTerminalAllowed(ctx, terminalId);
  return { module: moduleId, values: await resolveSettings(ctx, moduleId, terminalId) };
}

/**
 * PUT /settings/:module — store a partial override at a scope. The override is
 * validated against the module schema (invalid values rejected). Audited; cache
 * invalidated. Returns the resolved settings at the written scope.
 */
export async function setSettings(
  ctx: RouteContext,
  moduleId: string,
  body: SetSettingsBody,
): Promise<SettingsResponse> {
  assertSettingsModule(moduleId);
  if (body.scope !== "tenant" && !body.scopeId) {
    throw new ApiError({
      status: 400,
      code: "bad-request",
      title: "Bad Request",
      detail: `A ${body.scope}-scoped setting requires a scopeId.`,
    });
  }
  if (body.scope === "terminal") await assertTerminalAllowed(ctx, body.scopeId as string);
  else assertLocationAllowed(ctx, body.scope === "location" ? body.scopeId : null);
  try {
    validateSettingsOverride(moduleId, body.values);
  } catch (err) {
    throw new ApiError({
      status: 422,
      code: "validation",
      title: "Unprocessable Entity",
      detail: `Invalid settings for '${moduleId}': ${(err as Error).message}`,
    });
  }
  const scopeId = body.scope === "tenant" ? null : (body.scopeId ?? null);
  await ctx.tx`
    insert into tenant_settings (tenant_id, module_id, scope, scope_id, values)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${moduleId}, ${body.scope}, ${scopeId}, ${ctx.tx.json(body.values as never)}
    )
    on conflict (tenant_id, module_id, scope, coalesce(scope_id, '00000000-0000-0000-0000-000000000000'::uuid))
    do update set values = excluded.values, updated_at = now()
  `;
  await record(ctx.tx, ctx.tenantId, {
    action: "settings.changed",
    entityType: "settings",
    entityId: `${moduleId}:${body.scope}`,
    actorUserId: ctx.userId ?? null,
    afterSummary: { moduleId, scope: body.scope, scopeId, values: body.values },
    ip: ctx.request.ip,
  });
  invalidateTenant(ctx.tenantId);
  return {
    module: moduleId,
    values: await resolveSettings(ctx, moduleId, body.scope === "terminal" ? scopeId : null),
  };
}
