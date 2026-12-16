import { createHash, randomBytes } from "node:crypto";
import type {
  ConsentStatusResponse,
  ConsentSummary,
  EndImpersonationResponse,
  GrantConsentBody,
  ImpersonationStatusResponse,
  StartImpersonationBody,
  StartImpersonationResponse,
} from "@comdigit/contracts";
import { ForbiddenError, NotFoundError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";

/**
 * Support-impersonation service (T12; security.md "support impersonation").
 *
 * A tenant owner/admin grants time-boxed consent (≤ 4 h); Compass platform
 * staff then start a session against it. Starting a session is impossible
 * without an active grant (acceptance). The session's token (returned once, only
 * its hash stored) is sent per request as `x-impersonation-token`; the request
 * pipeline (register-routes) resolves it, makes the request act as the target
 * tenant user, and records the platform user as the impersonator on every audit
 * row. The session expires no later than the grant.
 */

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function toConsentSummary(row: {
  id: string;
  granted_by: string;
  reason: string | null;
  expires_at: Date;
  revoked_at: Date | null;
}): ConsentSummary {
  const expires = new Date(row.expires_at);
  const active = !row.revoked_at && expires.getTime() > Date.now();
  return {
    id: row.id,
    grantedBy: row.granted_by,
    reason: row.reason,
    expiresAt: expires.toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    active,
  };
}

type ConsentRow = Parameters<typeof toConsentSummary>[0];

/** The tenant's most recent consent grant, or null. */
async function latestGrant(ctx: RouteContext): Promise<ConsentRow | null> {
  const rows = (await ctx.tx`
    select id, granted_by, reason, expires_at, revoked_at
    from impersonation_grants
    order by created_at desc
    limit 1
  `) as unknown as ConsentRow[];
  return rows[0] ?? null;
}

/** Grant time-boxed consent for support impersonation. Supersedes any active grant. */
export async function grantConsent(
  ctx: RouteContext,
  body: GrantConsentBody,
): Promise<ConsentSummary> {
  // Close any still-active grant (and its live sessions) before opening a new one.
  await ctx.tx`
    update impersonation_grants set revoked_at = now()
    where revoked_at is null and expires_at > now()
  `;
  await ctx.tx`update impersonation_sessions set ended_at = now() where ended_at is null`;

  const expiresAt = new Date(Date.now() + body.durationMinutes * 60 * 1000);
  const rows = (await ctx.tx`
    insert into impersonation_grants (tenant_id, granted_by, reason, expires_at)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${ctx.userId ?? null}, ${body.reason ?? null}, ${expiresAt}
    )
    returning id, granted_by, reason, expires_at, revoked_at
  `) as unknown as ConsentRow[];
  const grant = rows[0] as ConsentRow;

  await record(ctx.tx, ctx.tenantId, {
    action: "impersonation.consent_granted",
    entityType: "impersonation_grant",
    entityId: grant.id,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: body.reason ?? "support impersonation consent granted",
    afterSummary: { expiresAt: expiresAt.toISOString(), durationMinutes: body.durationMinutes },
    ip: ctx.request.ip,
  });
  return toConsentSummary(grant);
}

export async function consentStatus(ctx: RouteContext): Promise<ConsentStatusResponse> {
  const grant = await latestGrant(ctx);
  return { grant: grant ? toConsentSummary(grant) : null };
}

/** Revoke the active consent grant and end any live sessions. */
export async function revokeConsent(ctx: RouteContext): Promise<ConsentStatusResponse> {
  await ctx.tx`
    update impersonation_grants set revoked_at = now()
    where revoked_at is null and expires_at > now()
  `;
  await ctx.tx`update impersonation_sessions set ended_at = now() where ended_at is null`;

  await record(ctx.tx, ctx.tenantId, {
    action: "impersonation.consent_revoked",
    entityType: "impersonation_grant",
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: "support impersonation consent revoked",
    ip: ctx.request.ip,
  });
  const grant = await latestGrant(ctx);
  return { grant: grant ? toConsentSummary(grant) : null };
}

/**
 * Start an impersonation session (platform staff only — the route's
 * `platform.impersonate` permission is non-assignable, so only a platform admin
 * passes the guard). Requires an active consent grant and a valid target member.
 */
export async function startImpersonation(
  ctx: RouteContext,
  body: StartImpersonationBody,
): Promise<StartImpersonationResponse> {
  const grant = await latestGrant(ctx);
  const grantActive =
    grant && !grant.revoked_at && new Date(grant.expires_at).getTime() > Date.now();
  if (!grant || !grantActive) {
    throw new ForbiddenError("No active impersonation consent for this tenant.");
  }

  // The target must be an active member of the tenant (RLS-scoped lookup).
  const members = (await ctx.tx`
    select 1 from memberships where user_id = ${body.targetUserId} and status = 'active' limit 1
  `) as unknown as unknown[];
  if (members.length === 0) throw new NotFoundError("Target user is not an active member.");

  // One live session per platform user per tenant.
  await ctx.tx`
    update impersonation_sessions set ended_at = now()
    where platform_user_id = ${ctx.userId ?? null} and ended_at is null
  `;

  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const expiresAt = new Date(grant.expires_at); // never outlive the grant

  const rows = (await ctx.tx`
    insert into impersonation_sessions (
      tenant_id, grant_id, platform_user_id, target_user_id, token_hash, expires_at
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${grant.id}, ${ctx.userId ?? null}, ${body.targetUserId}, ${tokenHash}, ${expiresAt}
    )
    returning id
  `) as unknown as { id: string }[];
  const sessionId = rows[0]?.id as string;

  await record(ctx.tx, ctx.tenantId, {
    action: "impersonation.started",
    entityType: "impersonation_session",
    entityId: sessionId,
    actorUserId: body.targetUserId,
    impersonatorUserId: ctx.userId ?? null,
    reason: "support impersonation session started",
    afterSummary: { grantId: grant.id, expiresAt: expiresAt.toISOString() },
    ip: ctx.request.ip,
  });

  return {
    sessionId,
    token,
    targetUserId: body.targetUserId,
    expiresAt: expiresAt.toISOString(),
  };
}

/** End the calling platform user's live session(s) for this tenant. */
export async function endImpersonation(ctx: RouteContext): Promise<EndImpersonationResponse> {
  const ended = (await ctx.tx`
    update impersonation_sessions set ended_at = now()
    where platform_user_id = ${ctx.userId ?? null} and ended_at is null
    returning id, target_user_id
  `) as unknown as { id: string; target_user_id: string }[];

  for (const s of ended) {
    await record(ctx.tx, ctx.tenantId, {
      action: "impersonation.ended",
      entityType: "impersonation_session",
      entityId: s.id,
      actorUserId: s.target_user_id,
      impersonatorUserId: ctx.userId ?? null,
      reason: "support impersonation session ended",
      ip: ctx.request.ip,
    });
  }
  return { ok: true };
}

/** The active impersonation on the current request (drives the UI banner). */
export function impersonationStatus(ctx: RouteContext): ImpersonationStatusResponse {
  const active = Boolean(ctx.impersonatorUserId);
  return {
    active,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    targetUserId: active ? (ctx.userId ?? null) : null,
    expiresAt: null,
  };
}
