import type {
  CapabilitiesResponse,
  InstallLicenceBody,
  LicenceStatusResponse,
  ListModulesResponse,
  ModuleStateDto,
  SetSettingsBody,
  SettingsResponse,
} from "@comdigit/contracts";
import {
  ALWAYS_ON_MODULE_IDS,
  assignablePermissionKeys,
  dependentsOf,
  type EffectiveLicence,
  getModule,
  isKnownModule,
  isLicensableModule,
  isModuleLicensed,
  LicencePayload,
  licensedModuleIds,
  MODULES,
  missingDependencies,
  platformDefaults,
  resolveEffectiveLicence,
  resolveModuleSettings,
  type SettingsLayers,
  validateSettingsOverride,
  verifyLicence,
} from "@comdigit/modules";
import { ApiError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";

/**
 * The `settings` module service (T10) — the licence, module enablement and the
 * hierarchical settings. It is the single place that decides, for a tenant:
 * which modules are licensed (from the installed Ed25519-signed licence, or demo
 * mode when none), which are enabled, and what a module's effective settings
 * are across the platform→tenant→location→terminal hierarchy. The route guard
 * and `/me/capabilities` read from here; the admin routes install the licence
 * and toggle modules and settings.
 *
 * A short per-tenant cache (the licensing snapshot and the per-module stored
 * settings layers) keeps the guard's per-request cost near zero; every write
 * invalidates the tenant's cache.
 */

/** A module route is called while the module is not licensed (403). */
export class ModuleNotLicensedError extends ApiError {
  constructor(moduleId: string) {
    super({
      status: 403,
      code: "module-not-licensed",
      title: "Forbidden",
      detail: `The '${moduleId}' module is not licensed for this instance.`,
    });
  }
}

/** A module route is called while the module is disabled for the tenant (403). */
export class ModuleDisabledError extends ApiError {
  constructor(moduleId: string) {
    super({
      status: 403,
      code: "module-disabled",
      title: "Forbidden",
      detail: `The '${moduleId}' module is disabled for this tenant.`,
    });
  }
}

// --- Caching ---------------------------------------------------------------

const CACHE_TTL_MS = 5_000;

interface LicensingSnapshot {
  effective: EffectiveLicence;
  /** Licensable module ids explicitly disabled by the tenant. */
  disabled: Set<string>;
}

interface StoredLayer {
  scope: "tenant" | "location" | "terminal";
  scopeId: string | null;
  values: Record<string, unknown>;
}

const licensingCache = new Map<string, { expires: number; value: LicensingSnapshot }>();
const settingsCache = new Map<string, { expires: number; value: StoredLayer[] }>();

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

// --- Licence ---------------------------------------------------------------

type LicenceRow = { payload: unknown };

/** The current installed licence payload for the tenant, or null (→ demo mode). */
async function currentLicencePayload(tx: RouteContext["tx"]): Promise<LicencePayload | null> {
  const rows = (await tx`
    select payload from tenant_licences order by row_version desc limit 1
  `) as unknown as LicenceRow[];
  const raw = rows[0]?.payload as { payload?: unknown } | undefined;
  if (!raw) return null;
  // Stored as the full signed document ({ payload, signature }); take the payload.
  const parsed = LicencePayload.safeParse(raw.payload ?? raw);
  return parsed.success ? parsed.data : null;
}

/** The tenant's licensing snapshot (cached): effective licence + disabled set. */
export async function licensingSnapshot(
  tx: RouteContext["tx"],
  tenantId: string,
): Promise<LicensingSnapshot> {
  const hit = licensingCache.get(tenantId);
  if (hit && hit.expires > Date.now()) return hit.value;

  const payload = await currentLicencePayload(tx);
  const effective = resolveEffectiveLicence(payload);
  const disabledRows = (await tx`
    select module_id from tenant_modules where enabled = false
  `) as unknown as { module_id: string }[];
  const value: LicensingSnapshot = {
    effective,
    disabled: new Set(disabledRows.map((r) => r.module_id)),
  };
  licensingCache.set(tenantId, { expires: Date.now() + CACHE_TTL_MS, value });
  return value;
}

/** The enabled module ids (always-on + licensed-and-not-disabled). */
function enabledModuleIds(snapshot: LicensingSnapshot): Set<string> {
  const enabled = new Set<string>(ALWAYS_ON_MODULE_IDS);
  for (const id of licensedModuleIds(snapshot.effective.payload)) {
    if (!snapshot.disabled.has(id)) enabled.add(id);
  }
  return enabled;
}

/**
 * The guard's module check (T10 acceptance: a disabled/unlicensed module's
 * routes return 403). Always-on modules are never gated. Throws
 * {@link ModuleNotLicensedError} / {@link ModuleDisabledError} otherwise.
 */
export async function assertModuleAvailable(
  tx: RouteContext["tx"],
  tenantId: string,
  moduleId: string,
): Promise<void> {
  if (!isLicensableModule(moduleId)) return;
  const snapshot = await licensingSnapshot(tx, tenantId);
  if (!isModuleLicensed(snapshot.effective.payload, moduleId)) {
    throw new ModuleNotLicensedError(moduleId);
  }
  if (snapshot.disabled.has(moduleId)) throw new ModuleDisabledError(moduleId);
}

/**
 * A non-throwing module check for sub-feature gating inside a service (T13: the
 * catalog is always on, but its variant/unit-conversion/pharmacy fields are only
 * honoured when the relevant module is enabled). Always-on modules are always
 * true. Unlike {@link assertModuleAvailable}, this returns a boolean so a caller
 * can conditionally include a field rather than reject the whole request.
 */
export async function isModuleEnabled(
  tx: RouteContext["tx"],
  tenantId: string,
  moduleId: string,
): Promise<boolean> {
  if (!isLicensableModule(moduleId)) return true;
  const snapshot = await licensingSnapshot(tx, tenantId);
  return isModuleLicensed(snapshot.effective.payload, moduleId) && !snapshot.disabled.has(moduleId);
}

function licenceStatus(effective: EffectiveLicence, installed: boolean): LicenceStatusResponse {
  const p = effective.payload;
  return {
    installed,
    source: effective.source,
    customerId: p.customerId,
    instanceId: p.instanceId,
    channel: p.channel,
    modules: p.modules,
    limits: p.limits,
    serviceUntil: p.serviceUntil,
    hostingUntil: p.hostingUntil,
    expiresAt: p.expiresAt,
    serviceStatus: effective.serviceStatus,
  };
}

/** GET /licence — the current licence status (demo mode when none installed). */
export async function getLicenceStatus(ctx: RouteContext): Promise<LicenceStatusResponse> {
  const payload = await currentLicencePayload(ctx.tx);
  return licenceStatus(resolveEffectiveLicence(payload), payload !== null);
}

/**
 * POST /licence — verify and install/replace the licence (platform role). The
 * signature is re-verified with the instance's configured public key; a tampered
 * or wrongly-signed licence is rejected. Audited.
 */
export async function installLicence(
  ctx: RouteContext,
  body: InstallLicenceBody,
): Promise<LicenceStatusResponse> {
  const verifyKey = ctx.request.server.licenceVerifyKey;
  const result = verifyLicence(body, verifyKey);
  if (!result.valid || !result.payload) {
    ctx.request.log.warn({ reason: result.reason }, "licence install rejected");
    throw new ApiError({
      status: 400,
      code: "licence-invalid",
      title: "Bad Request",
      detail: "The licence could not be verified (bad signature or malformed).",
    });
  }
  const p = result.payload;
  await ctx.tx`
    insert into tenant_licences (
      tenant_id, customer_id, instance_id, channel, payload, signature,
      service_until, hosting_until, expires_at, installed_by
    )
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${p.customerId}, ${p.instanceId}, ${p.channel},
      ${ctx.tx.json({ payload: p, signature: body.signature } as never)}, ${body.signature},
      ${p.serviceUntil}, ${p.hostingUntil ?? null}, ${p.expiresAt}, ${ctx.userId ?? null}
    )
  `;
  await record(ctx.tx, ctx.tenantId, {
    action: "licence.installed",
    entityType: "licence",
    entityId: p.instanceId,
    actorUserId: ctx.userId ?? null,
    reason: "licence installed/replaced",
    afterSummary: {
      customerId: p.customerId,
      channel: p.channel,
      modules: p.modules,
      limits: p.limits,
      serviceUntil: p.serviceUntil,
      expiresAt: p.expiresAt,
    },
    ip: ctx.request.ip,
  });
  invalidateTenant(ctx.tenantId);
  return licenceStatus(resolveEffectiveLicence(p), true);
}

// --- Module states ---------------------------------------------------------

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

// --- Settings --------------------------------------------------------------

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

// --- Capabilities ----------------------------------------------------------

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
    modules: [...enabled].sort(),
    limits,
    serviceStatus: snapshot.effective.serviceStatus,
    settings,
  };
}

// --- Limits (used by other modules on create) ------------------------------

/** The current count of a limited resource for the tenant (RLS-scoped). */
async function countResource(
  tx: RouteContext["tx"],
  table: "locations" | "terminals" | "memberships",
): Promise<number> {
  // Fixed queries (no interpolated identifiers): one per limited resource.
  const rows = (await (table === "locations"
    ? tx`select count(*)::int as n from locations`
    : table === "terminals"
      ? tx`select count(*)::int as n from terminals`
      : tx`select count(*)::int as n from memberships`)) as unknown as { n: number }[];
  return rows[0]?.n ?? 0;
}

/**
 * Enforce a licence limit before creating a limited resource (acceptance:
 * terminal/location/user limits enforced; phones count as terminals — the
 * `terminals` table counts every kind). Throws a 403 when the create would
 * exceed the licence. Called by the tenancy module (and later the user/
 * membership path) through this module's public surface.
 */
export async function assertCreateWithinLicence(
  ctx: RouteContext,
  resource: "location" | "terminal" | "user",
): Promise<void> {
  const snapshot = await licensingSnapshot(ctx.tx, ctx.tenantId);
  const limits = snapshot.effective.payload.limits;
  const table =
    resource === "location" ? "locations" : resource === "terminal" ? "terminals" : "memberships";
  const limit =
    resource === "location"
      ? limits.locations
      : resource === "terminal"
        ? limits.terminals
        : limits.users;
  if (limit === null) return; // unlimited
  const count = await countResource(ctx.tx, table);
  if (count >= limit) {
    throw new ApiError({
      status: 403,
      code: "licence-limit-exceeded",
      title: "Forbidden",
      detail: `The licence allows at most ${limit} ${resource}${limit === 1 ? "" : "s"}.`,
    });
  }
}
