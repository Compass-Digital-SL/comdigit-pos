import type { InstallLicenceBody, LicenceStatusResponse } from "@comdigit/contracts";
import {
  ALWAYS_ON_MODULE_IDS,
  type EffectiveLicence,
  isLicensableModule,
  isModuleLicensed,
  LicencePayload,
  licensedModuleIds,
  resolveEffectiveLicence,
  verifyLicence,
} from "@comdigit/modules";
import { ApiError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { CACHE_TTL_MS, invalidateTenant, type LicensingSnapshot, licensingCache } from "./cache.js";

/**
 * Licence side of the settings module (T10): the installed Ed25519-signed
 * licence (or demo mode when none), the module guard, and licence limits.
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
export function enabledModuleIds(snapshot: LicensingSnapshot): Set<string> {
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
