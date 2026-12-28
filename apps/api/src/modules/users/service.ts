import { createHash, randomBytes } from "node:crypto";
import type {
  AcceptInvitationBody,
  AcceptInvitationResponse,
  InvitationSummary,
  InviteUserBody,
  ListInvitationsResponse,
  ListUsersResponse,
  SetPinBody,
  UpdateUserRolesBody,
  UpdateUserStatusBody,
  UserSummary,
} from "@comdigit/contracts";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../errors.js";
import { assertLocationAllowed, holdsAt } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { hashPassword } from "../identity/index.js";
import { inviteEmail } from "./templates.js";

/**
 * The `users` module service (T12): staff listing, email invitations, role and
 * location-scope edits, activation state, 2FA reset and POS PIN. Every mutating
 * action writes the append-only audit log (with the impersonator when under
 * support impersonation). The privilege-escalation rule is enforced here: a
 * caller may only grant a role whose permissions are all within their own
 * effective set (platform admins excepted) — so a Manager can never hand out a
 * permission they do not themselves hold (acceptance).
 */

/** Invite links live for 7 days (acceptance: the link expires). */
export const INVITE_TTL_DAYS = 7;

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** The permission keys a tenant role grants. */
async function rolePermissionKeys(ctx: RouteContext, roleId: string): Promise<string[]> {
  const rows = (await ctx.tx`
    select permission from role_permissions where role_id = ${roleId}
  `) as unknown as { permission: string }[];
  return rows.map((r) => r.permission);
}

/** The role row (RLS-scoped to the tenant), or throw 404. */
async function requireRole(ctx: RouteContext, roleId: string): Promise<{ id: string }> {
  const rows = (await ctx.tx`select id from roles where id = ${roleId} limit 1`) as unknown as {
    id: string;
  }[];
  const row = rows[0];
  if (!row) throw new NotFoundError("Role not found.");
  return row;
}

/**
 * Throw 403 unless the caller holds every permission the role grants at every
 * location it is granted for (escalation guard). `null` = all locations.
 */
async function assertMayGrantRole(
  ctx: RouteContext,
  roleId: string,
  locationIds: readonly (string | null)[],
): Promise<void> {
  for (const locationId of locationIds) assertLocationAllowed(ctx, locationId);
  const perms = await rolePermissionKeys(ctx, roleId);
  const missing = perms.filter((p) => locationIds.some((l) => !holdsAt(ctx, p, l)));
  if (missing.length > 0) {
    throw new ForbiddenError(
      `You cannot grant a role with permissions you do not hold: ${missing.join(", ")}.`,
    );
  }
}

/**
 * Where pending invitations will grant a role once accepted (`null` = all
 * locations). Expired ones count: resending one makes it valid again.
 */
export async function pendingInvitationLocations(
  ctx: RouteContext,
  roleId: string,
): Promise<(string | null)[]> {
  const rows = (await ctx.tx`
    select location_ids from invitations where role_id = ${roleId} and status = 'pending'
  `) as unknown as { location_ids: string[] | null }[];
  return rows.flatMap((r) => (r.location_ids?.length ? r.location_ids : [null]));
}

/** Validate that every location id belongs to the tenant (RLS-scoped). */
async function assertLocationsExist(ctx: RouteContext, locationIds: string[]): Promise<void> {
  if (locationIds.length === 0) return;
  const rows = (await ctx.tx`
    select id from locations where id = any(${locationIds}::uuid[])
  `) as unknown as { id: string }[];
  if (rows.length !== new Set(locationIds).size) {
    throw new BadRequestError("One or more locations do not exist in this tenant.");
  }
}

/** Confirm the user is an existing member of the tenant (RLS-scoped), or throw 404. */
async function requireMembership(ctx: RouteContext, userId: string): Promise<{ status: string }> {
  const rows = (await ctx.tx`
    select status from memberships where user_id = ${userId} limit 1
  `) as unknown as { status: string }[];
  const row = rows[0];
  if (!row) throw new NotFoundError("User is not a member of this tenant.");
  return row;
}

// --- Users ---------------------------------------------------------------

export async function listUsers(ctx: RouteContext): Promise<ListUsersResponse> {
  const members = (await ctx.tx`
    select m.user_id, m.status, m.default_location_id,
           u.email, u.name, u.email_verified, u.two_factor_enabled
    from memberships m
    join "user" u on u.id = m.user_id
    order by u.email
  `) as unknown as {
    user_id: string;
    status: "pending" | "active" | "revoked";
    default_location_id: string | null;
    email: string;
    name: string | null;
    email_verified: boolean;
    two_factor_enabled: boolean | null;
  }[];

  const assignments = (await ctx.tx`
    select ra.user_id, ra.role_id, ra.location_id, r.key, r.name
    from role_assignments ra
    join roles r on r.tenant_id = ra.tenant_id and r.id = ra.role_id
  `) as unknown as {
    user_id: string;
    role_id: string;
    location_id: string | null;
    key: string;
    name: string;
  }[];

  const pins = (await ctx.tx`
    select user_id from user_pins where status = 'active'
  `) as unknown as { user_id: string }[];
  const withPin = new Set(pins.map((p) => p.user_id));

  const rolesByUser = new Map<string, UserSummary["roles"]>();
  for (const a of assignments) {
    const list = rolesByUser.get(a.user_id) ?? [];
    list.push({ roleId: a.role_id, locationId: a.location_id, roleKey: a.key, roleName: a.name });
    rolesByUser.set(a.user_id, list);
  }

  const users: UserSummary[] = members.map((m) => ({
    id: m.user_id,
    email: m.email,
    name: m.name,
    emailVerified: m.email_verified,
    twoFactorEnabled: m.two_factor_enabled ?? false,
    status: m.status,
    defaultLocationId: m.default_location_id,
    roles: rolesByUser.get(m.user_id) ?? [],
    hasActivePin: withPin.has(m.user_id),
  }));
  return { users };
}

// --- Invitations ---------------------------------------------------------

function toInvitationSummary(row: {
  id: string;
  email: string;
  name: string | null;
  role_id: string;
  location_ids: string[] | null;
  status: "pending" | "accepted" | "cancelled";
  invited_by: string;
  expires_at: Date;
  accepted_at: Date | null;
}): InvitationSummary {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    roleId: row.role_id,
    locationIds: row.location_ids,
    status: row.status,
    invitedBy: row.invited_by,
    expiresAt: new Date(row.expires_at).toISOString(),
    acceptedAt: row.accepted_at ? new Date(row.accepted_at).toISOString() : null,
  };
}

/** The invite-link base URL (the admin origin). */
function inviteUrl(ctx: RouteContext, token: string): string {
  const base = ctx.request.server.appConfig.auth.baseURL.replace(/\/$/, "");
  return `${base}/invite?token=${token}`;
}

export async function inviteUser(
  ctx: RouteContext,
  body: InviteUserBody,
): Promise<InvitationSummary> {
  await requireRole(ctx, body.roleId);
  const locationIds = body.locationIds ?? [];
  await assertMayGrantRole(ctx, body.roleId, locationIds.length > 0 ? locationIds : [null]);
  await assertLocationsExist(ctx, locationIds);

  // Supersede any existing pending invite for this email (keeps the partial
  // unique index satisfied and invalidates the old link).
  await ctx.tx`
    update invitations set status = 'cancelled'
    where lower(email) = lower(${body.email}) and status = 'pending'
  `;

  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
  const locationsJson = locationIds.length > 0 ? ctx.tx.json(locationIds) : null;

  const rows = (await ctx.tx`
    insert into invitations (
      tenant_id, email, name, role_id, location_ids, invited_by, token_hash, expires_at
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${body.email}, ${body.name ?? null}, ${body.roleId}, ${locationsJson},
      ${ctx.userId ?? null}, ${tokenHash}, ${expiresAt}
    )
    returning id, email, name, role_id, location_ids, status, invited_by, expires_at, accepted_at
  `) as unknown as Parameters<typeof toInvitationSummary>[0][];

  const invite = rows[0] as Parameters<typeof toInvitationSummary>[0];

  await sendInvite(ctx, {
    to: body.email,
    appName: ctx.request.server.appConfig.auth.appName,
    url: inviteUrl(ctx, token),
    expiryDays: INVITE_TTL_DAYS,
    inviterName: ctx.userId ?? "an administrator",
  });

  await record(ctx.tx, ctx.tenantId, {
    action: "users.invited",
    entityType: "invitation",
    entityId: invite.id,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: "staff invitation created",
    afterSummary: { email: body.email, roleId: body.roleId, locationIds },
    ip: ctx.request.ip,
  });

  return toInvitationSummary(invite);
}

export async function listInvitations(ctx: RouteContext): Promise<ListInvitationsResponse> {
  const rows = (await ctx.tx`
    select id, email, name, role_id, location_ids, status, invited_by, expires_at, accepted_at
    from invitations
    order by created_at desc
    limit 500
  `) as unknown as Parameters<typeof toInvitationSummary>[0][];
  return { invitations: rows.map(toInvitationSummary) };
}

export async function resendInvitation(
  ctx: RouteContext,
  invitationId: string,
): Promise<InvitationSummary> {
  const rows = (await ctx.tx`
    select id, email, name, role_id, status from invitations where id = ${invitationId} limit 1
  `) as unknown as { id: string; email: string; name: string | null; status: string }[];
  const row = rows[0];
  if (!row) throw new NotFoundError("Invitation not found.");
  if (row.status !== "pending") throw new ConflictError("Only a pending invitation can be resent.");

  const token = randomBytes(32).toString("base64url");
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
  const updated = (await ctx.tx`
    update invitations set token_hash = ${tokenHash}, expires_at = ${expiresAt}
    where id = ${invitationId}
    returning id, email, name, role_id, location_ids, status, invited_by, expires_at, accepted_at
  `) as unknown as Parameters<typeof toInvitationSummary>[0][];

  await sendInvite(ctx, {
    to: row.email,
    appName: ctx.request.server.appConfig.auth.appName,
    url: inviteUrl(ctx, token),
    expiryDays: INVITE_TTL_DAYS,
    inviterName: ctx.userId ?? "an administrator",
  });

  await record(ctx.tx, ctx.tenantId, {
    action: "users.invite_resent",
    entityType: "invitation",
    entityId: invitationId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    ip: ctx.request.ip,
  });
  return toInvitationSummary(updated[0] as Parameters<typeof toInvitationSummary>[0]);
}

export async function cancelInvitation(
  ctx: RouteContext,
  invitationId: string,
): Promise<InvitationSummary> {
  const updated = (await ctx.tx`
    update invitations set status = 'cancelled'
    where id = ${invitationId} and status = 'pending'
    returning id, email, name, role_id, location_ids, status, invited_by, expires_at, accepted_at
  `) as unknown as Parameters<typeof toInvitationSummary>[0][];
  if (updated.length === 0) {
    throw new ConflictError("Invitation not found or not pending.");
  }
  await record(ctx.tx, ctx.tenantId, {
    action: "users.invite_cancelled",
    entityType: "invitation",
    entityId: invitationId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    ip: ctx.request.ip,
  });
  return toInvitationSummary(updated[0] as Parameters<typeof toInvitationSummary>[0]);
}

export async function acceptInvitation(
  ctx: RouteContext,
  body: AcceptInvitationBody,
): Promise<AcceptInvitationResponse> {
  const tokenHash = sha256(body.token);
  const rows = (await ctx.tx`
    select id, email, role_id, location_ids, expires_at, status
    from invitations where token_hash = ${tokenHash} limit 1
  `) as unknown as {
    id: string;
    email: string;
    role_id: string;
    location_ids: string[] | null;
    expires_at: Date;
    status: string;
  }[];
  const invite = rows[0];
  if (invite?.status !== "pending") throw new BadRequestError("Invalid invitation.");
  if (new Date(invite.expires_at).getTime() <= Date.now()) {
    throw new BadRequestError("This invitation has expired.");
  }

  // Create the Better Auth account (its tables are RLS-free, handled by the auth
  // instance). The invited email is already proven, so we mark it verified.
  const auth = ctx.request.server.auth;
  let userId: string;
  try {
    const result = await auth.api.signUpEmail({
      body: { email: invite.email, password: body.password, name: body.name },
    });
    userId = result.user.id;
  } catch (err) {
    const status = (err as { statusCode?: number })?.statusCode;
    if (status && status < 500) {
      throw new ConflictError("An account already exists for this email.");
    }
    throw err;
  }
  await ctx.tx`update "user" set email_verified = true where id = ${userId}`;

  // Activate membership and apply the invited role at the invited location scope.
  await ctx.tx`
    insert into memberships (tenant_id, user_id, status)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${userId}, 'active')
    on conflict do nothing
  `;
  const locationIds = invite.location_ids ?? [];
  if (locationIds.length === 0) {
    await ctx.tx`
      insert into role_assignments (tenant_id, user_id, role_id, location_id)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${userId}, ${invite.role_id}, null)
      on conflict do nothing
    `;
  } else {
    for (const locationId of locationIds) {
      await ctx.tx`
        insert into role_assignments (tenant_id, user_id, role_id, location_id)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${userId}, ${invite.role_id}, ${locationId})
        on conflict do nothing
      `;
    }
  }

  await ctx.tx`
    update invitations set status = 'accepted', accepted_at = now(), accepted_user_id = ${userId}
    where id = ${invite.id}
  `;

  await record(ctx.tx, ctx.tenantId, {
    action: "users.joined",
    entityType: "user",
    entityId: userId,
    actorUserId: userId,
    reason: "invitation accepted",
    afterSummary: { email: invite.email, invitationId: invite.id },
    ip: ctx.request.ip,
  });

  return { userId, email: invite.email };
}

// --- Role / location edits, activation, 2FA, PIN -------------------------

export async function updateUserRoles(
  ctx: RouteContext,
  userId: string,
  body: UpdateUserRolesBody,
): Promise<UserSummary> {
  await requireMembership(ctx, userId);
  for (const grant of body.roles) {
    await requireRole(ctx, grant.roleId);
    await assertMayGrantRole(ctx, grant.roleId, [grant.locationId ?? null]);
    if (grant.locationId) await assertLocationsExist(ctx, [grant.locationId]);
  }

  // Replacing the set also removes what is there now, wherever it applies.
  const current = (await ctx.tx`
    select location_id from role_assignments where user_id = ${userId}
  `) as unknown as { location_id: string | null }[];
  for (const row of current) assertLocationAllowed(ctx, row.location_id);

  await ctx.tx`delete from role_assignments where user_id = ${userId}`;
  for (const grant of body.roles) {
    await ctx.tx`
      insert into role_assignments (tenant_id, user_id, role_id, location_id)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${userId}, ${grant.roleId}, ${grant.locationId ?? null}
      )
      on conflict do nothing
    `;
  }

  await record(ctx.tx, ctx.tenantId, {
    action: "users.roles_changed",
    entityType: "user",
    entityId: userId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: "role assignments replaced",
    afterSummary: { roles: body.roles },
    ip: ctx.request.ip,
  });

  const { users } = await listUsers(ctx);
  const summary = users.find((u) => u.id === userId);
  if (!summary) throw new NotFoundError("User is not a member of this tenant.");
  return summary;
}

export async function updateUserStatus(
  ctx: RouteContext,
  userId: string,
  body: UpdateUserStatusBody,
): Promise<UserSummary> {
  await requireMembership(ctx, userId);
  await ctx.tx`
    update memberships set status = ${body.status} where user_id = ${userId}
  `;

  if (body.status === "revoked") {
    // Deactivation revokes all sessions now and marks POS PINs for wipe at the
    // terminal's next sync (acceptance). The session table is RLS-free; the
    // membership check above confirmed the user belongs to this tenant.
    await ctx.tx`delete from "session" where user_id = ${userId}`;
    await ctx.tx`
      update user_pins set status = 'revoked', revoked_at = now()
      where user_id = ${userId} and status = 'active'
    `;
  }

  await record(ctx.tx, ctx.tenantId, {
    action: body.status === "revoked" ? "users.deactivated" : "users.reactivated",
    entityType: "user",
    entityId: userId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    ip: ctx.request.ip,
  });

  const { users } = await listUsers(ctx);
  const summary = users.find((u) => u.id === userId);
  if (!summary) throw new NotFoundError("User is not a member of this tenant.");
  return summary;
}

export async function resetTwoFactor(ctx: RouteContext, userId: string): Promise<{ ok: boolean }> {
  await requireMembership(ctx, userId);
  // Clear the user's TOTP enrolment so the 2FA-by-role gate forces re-setup.
  await ctx.tx`delete from two_factor where user_id = ${userId}`;
  await ctx.tx`update "user" set two_factor_enabled = false where id = ${userId}`;

  await record(ctx.tx, ctx.tenantId, {
    action: "users.twofa_reset",
    entityType: "user",
    entityId: userId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: "two-factor authentication reset by an administrator",
    ip: ctx.request.ip,
  });
  return { ok: true };
}

export async function setPin(
  ctx: RouteContext,
  userId: string,
  body: SetPinBody,
): Promise<{ ok: boolean }> {
  await requireMembership(ctx, userId);
  const pinHash = await hashPassword(body.pin);
  await ctx.tx`
    insert into user_pins (tenant_id, user_id, pin_hash, status, set_by)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${userId}, ${pinHash}, 'active', ${ctx.userId ?? null}
    )
    on conflict (tenant_id, user_id)
    do update set pin_hash = excluded.pin_hash, status = 'active', revoked_at = null,
                  set_by = excluded.set_by
  `;

  await record(ctx.tx, ctx.tenantId, {
    action: "users.pin_set",
    entityType: "user",
    entityId: userId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: "POS PIN set or reset",
    ip: ctx.request.ip,
  });
  return { ok: true };
}

// --- Invite email --------------------------------------------------------

interface SendInviteInput {
  to: string;
  appName: string;
  url: string;
  expiryDays: number;
  inviterName: string;
}

/** Send the invitation email through the identity module's email adapter. */
async function sendInvite(ctx: RouteContext, input: SendInviteInput): Promise<void> {
  const message = inviteEmail({
    appName: input.appName,
    to: input.to,
    url: input.url,
    expiryDays: input.expiryDays,
    inviterName: input.inviterName,
  });
  await ctx.request.server.emailAdapter.send(message);
}
