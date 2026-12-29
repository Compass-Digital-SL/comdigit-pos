import type {
  CreateRoleBody,
  GenericOk,
  ListRolesResponse,
  RoleSummary,
  UpdateRoleBody,
} from "@comdigit/contracts";
import { isAssignablePermissionKey } from "@comdigit/modules";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../errors.js";
import { holdsAt, onlyLocationId } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { pendingInvitationLocations } from "../users/index.js";

/**
 * Role administration (T12): list roles, and create / edit / delete custom
 * roles. System roles are read-only. The privilege-escalation rule is enforced
 * here too — a caller may only put a permission on a role if they themselves
 * hold it (platform admins excepted), so a Manager cannot mint a role that
 * grants more than they have (acceptance).
 */

function callerHolds(ctx: RouteContext, key: string): boolean {
  if (ctx.access?.isPlatformAdmin) return true;
  return ctx.access?.permissions.has(key) ?? false;
}

/** Validate that every requested permission key is assignable and held by the caller. */
function assertGrantablePermissions(ctx: RouteContext, permissions: string[]): void {
  const unknown = permissions.filter((p) => !isAssignablePermissionKey(p));
  if (unknown.length > 0) {
    throw new BadRequestError(`Not assignable permissions: ${unknown.join(", ")}.`);
  }
  if (ctx.access?.isPlatformAdmin) return;
  const missing = permissions.filter((p) => !callerHolds(ctx, p));
  if (missing.length > 0) {
    throw new ForbiddenError(
      `You cannot grant permissions you do not hold: ${missing.join(", ")}.`,
    );
  }
}

/** Does the edit add a permission to the role, or raise one of its discount ceilings? */
async function widensRole(
  ctx: RouteContext,
  roleId: string,
  body: UpdateRoleBody,
): Promise<boolean> {
  const rows = (await ctx.tx`
    select max_line_ppm, max_order_ppm,
      array(select permission from role_permissions where role_id = roles.id) as permissions
    from roles where id = ${roleId}
  `) as unknown as { max_line_ppm: number; max_order_ppm: number; permissions: string[] }[];
  const current = rows[0];
  return (
    !current ||
    body.maxLinePpm > current.max_line_ppm ||
    body.maxOrderPpm > current.max_order_ppm ||
    body.permissions.some((p) => !current.permissions.includes(p))
  );
}

/**
 * Editing a role changes it wherever it is granted. Throw 403 unless the caller
 * may edit roles, and holds every requested permission, at each of those places
 * (`null` = all locations), pending invitations included.
 *
 * In a one-shop tenant a role at that shop is enough for an all-locations grant,
 * unless the edit adds a permission or raises a discount ceiling: the grant would
 * carry those to every shop opened later.
 */
async function assertMayEditGrantedRole(
  ctx: RouteContext,
  roleId: string,
  body: UpdateRoleBody,
): Promise<void> {
  const assigned = (await ctx.tx`
    select distinct location_id from role_assignments where role_id = ${roleId}
  `) as unknown as { location_id: string | null }[];
  const grants = [
    ...assigned.map((r) => r.location_id),
    ...(await pendingInvitationLocations(ctx, roleId)),
  ];
  const everywhere = grants.includes(null);
  if (everywhere && !holdsAt(ctx, ctx.permission, null) && (await widensRole(ctx, roleId, body))) {
    throw new ForbiddenError(
      "This role applies to all locations, so only someone who manages roles at all locations can add to it.",
    );
  }
  const only = everywhere ? await onlyLocationId(ctx) : null;
  const granted = grants.map((locationId) => locationId ?? only);
  if (granted.some((l) => !holdsAt(ctx, ctx.permission, l))) {
    throw new ForbiddenError("This role is used at locations where you cannot manage roles.");
  }
  const missing = body.permissions.filter((p) => granted.some((l) => !holdsAt(ctx, p, l)));
  if (missing.length > 0) {
    throw new ForbiddenError(
      `This role is used at locations where you do not hold: ${missing.join(", ")}.`,
    );
  }
}

export async function listRoles(ctx: RouteContext): Promise<ListRolesResponse> {
  const roles = (await ctx.tx`
    select id, key, name, description, is_system, max_line_ppm, max_order_ppm
    from roles order by is_system desc, name
  `) as unknown as {
    id: string;
    key: string;
    name: string;
    description: string | null;
    is_system: boolean;
    max_line_ppm: number;
    max_order_ppm: number;
  }[];
  const perms = (await ctx.tx`
    select role_id, permission from role_permissions
  `) as unknown as { role_id: string; permission: string }[];
  const byRole = new Map<string, string[]>();
  for (const p of perms) {
    const list = byRole.get(p.role_id) ?? [];
    list.push(p.permission);
    byRole.set(p.role_id, list);
  }
  return {
    roles: roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: r.is_system,
      maxLinePpm: r.max_line_ppm,
      maxOrderPpm: r.max_order_ppm,
      permissions: (byRole.get(r.id) ?? []).sort(),
    })),
  };
}

export async function createRole(ctx: RouteContext, body: CreateRoleBody): Promise<RoleSummary> {
  assertGrantablePermissions(ctx, body.permissions);

  const existing = (await ctx.tx`
    select 1 from roles where key = ${body.key} limit 1
  `) as unknown as unknown[];
  if (existing.length > 0) throw new ConflictError("A role with that key already exists.");

  const rows = (await ctx.tx`
    insert into roles (tenant_id, key, name, description, is_system, max_line_ppm, max_order_ppm)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${body.key}, ${body.name}, ${body.description ?? null}, false,
      ${body.maxLinePpm}, ${body.maxOrderPpm}
    )
    returning id
  `) as unknown as { id: string }[];
  const roleId = rows[0]?.id as string;
  for (const permission of body.permissions) {
    await ctx.tx`
      insert into role_permissions (tenant_id, role_id, permission)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${roleId}, ${permission})
    `;
  }

  await record(ctx.tx, ctx.tenantId, {
    action: "roles.created",
    entityType: "role",
    entityId: roleId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    afterSummary: { key: body.key, permissions: body.permissions },
    ip: ctx.request.ip,
  });
  return single(await listRoles(ctx), roleId);
}

/** The role, or throw; also rejects editing a system role. */
async function requireCustomRole(ctx: RouteContext, roleId: string): Promise<void> {
  const rows = (await ctx.tx`
    select is_system from roles where id = ${roleId} limit 1
  `) as unknown as { is_system: boolean }[];
  const row = rows[0];
  if (!row) throw new NotFoundError("Role not found.");
  if (row.is_system) throw new ConflictError("System roles cannot be modified.");
}

export async function updateRole(
  ctx: RouteContext,
  roleId: string,
  body: UpdateRoleBody,
): Promise<RoleSummary> {
  await requireCustomRole(ctx, roleId);
  assertGrantablePermissions(ctx, body.permissions);
  await assertMayEditGrantedRole(ctx, roleId, body);

  await ctx.tx`
    update roles
    set name = ${body.name}, description = ${body.description ?? null},
        max_line_ppm = ${body.maxLinePpm}, max_order_ppm = ${body.maxOrderPpm}
    where id = ${roleId}
  `;
  await ctx.tx`delete from role_permissions where role_id = ${roleId}`;
  for (const permission of body.permissions) {
    await ctx.tx`
      insert into role_permissions (tenant_id, role_id, permission)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${roleId}, ${permission})
    `;
  }

  await record(ctx.tx, ctx.tenantId, {
    action: "roles.updated",
    entityType: "role",
    entityId: roleId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    afterSummary: { permissions: body.permissions },
    ip: ctx.request.ip,
  });
  return single(await listRoles(ctx), roleId);
}

export async function deleteRole(ctx: RouteContext, roleId: string): Promise<GenericOk> {
  await requireCustomRole(ctx, roleId);
  const assigned = (await ctx.tx`
    select 1 from role_assignments where role_id = ${roleId} limit 1
  `) as unknown as unknown[];
  if (assigned.length > 0) {
    throw new ConflictError("This role is assigned to users; reassign them first.");
  }
  await ctx.tx`delete from roles where id = ${roleId}`;

  await record(ctx.tx, ctx.tenantId, {
    action: "roles.deleted",
    entityType: "role",
    entityId: roleId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    ip: ctx.request.ip,
  });
  return { ok: true };
}

function single(list: ListRolesResponse, roleId: string): RoleSummary {
  const role = list.roles.find((r) => r.id === roleId);
  if (!role) throw new NotFoundError("Role not found.");
  return role;
}
