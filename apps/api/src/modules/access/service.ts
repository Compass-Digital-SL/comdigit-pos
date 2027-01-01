import { createHash, randomBytes } from "node:crypto";
import type {
  MyPermissionsResponse,
  OverrideConsumeBody,
  OverrideConsumeResponse,
  OverrideRequestBody,
  OverrideRequestResponse,
} from "@comdigit/contracts";
import { assignablePermissionKeys, isKnownPermission } from "@comdigit/modules";
import { BadRequestError, ForbiddenError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { verifyPassword } from "../identity/index.js";

/**
 * The `access` module service (T09). Three runtime surfaces:
 *  - the caller's own effective permissions (`/me/permissions`), read from the
 *    request-cached {@link RouteContext.access};
 *  - manager override tokens — request (a supervisor authenticates and a
 *    single-use, 60 s, action+context-bound token is issued) and consume (the
 *    token is verified and marked used exactly once);
 * both override steps are written to the append-only audit log.
 */

export const OVERRIDE_TTL_SECONDS = 60;

/** Unlimited ceiling returned for platform staff / owners (ppm). */
const UNLIMITED = { maxLinePpm: 1_000_000, maxOrderPpm: 1_000_000 };

/** Deterministic JSON for hashing the override context (keys sorted recursively). */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** The action+context fingerprint a token is bound to. */
export function contextHash(action: string, context: unknown): string {
  return sha256(`${action}\n${stableStringify(context ?? {})}`);
}

/** Build the `/me/permissions` response from the request-resolved access. */
export function myPermissions(ctx: RouteContext): MyPermissionsResponse {
  const access = ctx.access;
  const isPlatformAdmin = access?.isPlatformAdmin ?? false;
  const permissions = isPlatformAdmin
    ? assignablePermissionKeys()
    : [...(access?.permissions ?? [])];
  const limits = isPlatformAdmin
    ? { ...UNLIMITED, maxLineAmountMinor: null }
    : (access?.discountLimits ?? { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null });

  return {
    userId: ctx.userId ?? null,
    tenantId: ctx.tenantId,
    locationId: ctx.locationId ?? null,
    isPlatformAdmin,
    permissions: permissions.sort(),
    discountLimits: {
      maxLinePpm: limits.maxLinePpm,
      maxOrderPpm: limits.maxOrderPpm,
      maxLineAmountMinor: limits.maxLineAmountMinor,
    },
  };
}

type AuthRow = { user_id: string; password: string | null };

/** Resolve and verify the approving supervisor's credentials; returns their user id. */
async function authenticateApprover(
  ctx: RouteContext,
  email: string,
  password: string,
): Promise<string> {
  const rows = (await ctx.tx`
    select u.id as user_id, a.password as password
    from "user" u
    join "account" a on a.user_id = u.id and a.provider_id = 'credential'
    where lower(u.email) = lower(${email})
    limit 1
  `) as unknown as AuthRow[];
  const row = rows[0];
  if (!row?.password) throw new ForbiddenError("Invalid supervisor credentials.");
  const ok = await verifyPassword({ hash: row.password, password });
  if (!ok) throw new ForbiddenError("Invalid supervisor credentials.");
  return row.user_id;
}

/** Does the approver hold `action` in this tenant (platform admin / all-location or any-location grant)? */
async function approverMayAuthorise(
  ctx: RouteContext,
  approverId: string,
  action: string,
): Promise<boolean> {
  const admin = (await ctx.tx`
    select 1 from platform_admin where user_id = ${approverId} limit 1
  `) as unknown as unknown[];
  if (admin.length > 0) return true;

  // Must be an active member of the tenant.
  const member = (await ctx.tx`
    select 1 from memberships where user_id = ${approverId} and status = 'active' limit 1
  `) as unknown as unknown[];
  if (member.length === 0) return false;

  // Any of the approver's role grants (any location) carrying the action suffices.
  const perm = (await ctx.tx`
    select 1
    from role_assignments ra
    join role_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id
    where ra.user_id = ${approverId} and rp.permission = ${action}
    limit 1
  `) as unknown as unknown[];
  return perm.length > 0;
}

/**
 * Request a manager override token. The approver authenticates (online password
 * path; POS PIN is T20) and must hold the action permission. The token is
 * random and returned once; only its hash is stored, bound to the action and a
 * hash of the context, expiring in {@link OVERRIDE_TTL_SECONDS}. Audited.
 */
export async function requestOverride(
  ctx: RouteContext,
  body: OverrideRequestBody,
): Promise<OverrideRequestResponse> {
  if (!isKnownPermission(body.action)) {
    throw new BadRequestError(`Unknown override action '${body.action}'.`);
  }
  const approverId = await authenticateApprover(ctx, body.approverEmail, body.approverPassword);
  if (!(await approverMayAuthorise(ctx, approverId, body.action))) {
    throw new ForbiddenError(`The supervisor cannot authorise '${body.action}'.`);
  }

  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const ctxHash = contextHash(body.action, body.context);
  const expiresAt = new Date(Date.now() + OVERRIDE_TTL_SECONDS * 1000);

  await ctx.tx`
    insert into override_tokens (
      tenant_id, action, context_hash, token_hash, requested_by, approved_by, expires_at
    )
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${body.action}, ${ctxHash}, ${tokenHash}, ${ctx.userId ?? approverId}, ${approverId}, ${expiresAt}
    )
  `;

  await record(ctx.tx, ctx.tenantId, {
    action: "override.granted",
    entityType: "override",
    entityId: body.action,
    actorUserId: ctx.userId ?? null,
    reason: "manager override requested",
    afterSummary: { action: body.action, approvedBy: approverId, requestedBy: ctx.userId ?? null },
    ip: ctx.request.ip,
  });

  return {
    token,
    action: body.action,
    expiresAt: expiresAt.toISOString(),
    contextHash: ctxHash,
  };
}

/**
 * Consume a manager override token: it must match the action and context, be
 * unexpired and unused, and is marked used atomically (so a second attempt
 * fails). A successful use is audited with both identities (requester and
 * approver). A reused / wrong-action / expired token yields 403.
 */
export async function consumeOverride(
  ctx: RouteContext,
  body: OverrideConsumeBody,
): Promise<OverrideConsumeResponse> {
  const tokenHash = sha256(body.token);
  const ctxHash = contextHash(body.action, body.context);

  // Atomic single-use: only an unconsumed, unexpired, matching token flips.
  const consumed = (await ctx.tx`
    update override_tokens
    set consumed_at = now()
    where token_hash = ${tokenHash}
      and action = ${body.action}
      and context_hash = ${ctxHash}
      and consumed_at is null
      and expires_at > now()
    returning id, requested_by, approved_by
  `) as unknown as { id: string; requested_by: string; approved_by: string }[];

  if (consumed.length === 0) {
    // Distinguish the cause for a clearer error (without leaking token validity).
    const exists = (await ctx.tx`
      select consumed_at, expires_at, action, context_hash
      from override_tokens where token_hash = ${tokenHash} limit 1
    `) as unknown as {
      consumed_at: Date | null;
      expires_at: Date;
      action: string;
      context_hash: string;
    }[];
    const row = exists[0];
    if (!row) throw new ForbiddenError("Invalid override token.");
    if (row.action !== body.action || row.context_hash !== ctxHash) {
      throw new ForbiddenError("Override token does not match this action/context.");
    }
    if (row.consumed_at) throw new ForbiddenError("Override token already used.");
    throw new ForbiddenError("Override token has expired.");
  }

  const row = consumed[0];
  await record(ctx.tx, ctx.tenantId, {
    action: "override.used",
    entityType: "override",
    entityId: body.action,
    actorUserId: row?.requested_by ?? ctx.userId ?? null,
    reason: "manager override used",
    afterSummary: {
      action: body.action,
      requestedBy: row?.requested_by ?? null,
      approvedBy: row?.approved_by ?? null,
    },
    ip: ctx.request.ip,
  });

  return { ok: true, action: body.action };
}

/**
 * Does a staff member hold `permission` at a location? For commands a terminal
 * pushes: they carry no user session, so the guard cannot check the person named in
 * the payload (T25). Active members only.
 */
export async function staffHolds(
  tx: RouteContext["tx"],
  staffId: string,
  permission: string,
  locationId: string,
): Promise<boolean> {
  const rows = (await tx`
    select 1 from role_assignments ra
    join role_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id
    join memberships m on m.tenant_id = ra.tenant_id and m.user_id = ra.user_id
    where ra.user_id = ${staffId} and m.status = 'active' and rp.permission = ${permission}
      and (ra.location_id is null or ra.location_id = ${locationId})
    limit 1
  `) as unknown as unknown[];
  return rows.length > 0;
}
