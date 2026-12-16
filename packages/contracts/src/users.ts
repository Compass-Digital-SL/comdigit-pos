import { z } from "zod";

/**
 * User-management DTOs (T12): the staff list, email invitations (create /
 * accept / resend / cancel), role and location-scope edits, activation state,
 * 2FA reset and POS PIN. Role administration shares the `roles.*` DTOs below.
 * Shared by the API and its clients/SDK.
 */

// --- Shared --------------------------------------------------------------

export const GenericOk = z.object({ ok: z.boolean() });
export type GenericOk = z.infer<typeof GenericOk>;

export const UserIdParam = z.object({ userId: z.string().min(1) });
export type UserIdParam = z.infer<typeof UserIdParam>;

export const InvitationIdParam = z.object({ invitationId: z.string().uuid() });
export type InvitationIdParam = z.infer<typeof InvitationIdParam>;

/** One role grant on a user: a role, optionally scoped to a single location (null = all). */
export const RoleGrant = z.object({
  roleId: z.string().uuid(),
  locationId: z.string().uuid().nullable(),
});
export type RoleGrant = z.infer<typeof RoleGrant>;

/** A resolved role grant, carrying the role's key/name for display. */
export const ResolvedRoleGrant = RoleGrant.extend({
  roleKey: z.string(),
  roleName: z.string(),
});
export type ResolvedRoleGrant = z.infer<typeof ResolvedRoleGrant>;

// --- Users ---------------------------------------------------------------

export const UserSummary = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
  /** Membership status within this tenant. */
  status: z.enum(["pending", "active", "revoked"]),
  defaultLocationId: z.string().nullable(),
  roles: z.array(ResolvedRoleGrant),
  hasActivePin: z.boolean(),
});
export type UserSummary = z.infer<typeof UserSummary>;

export const ListUsersResponse = z.object({ users: z.array(UserSummary) });
export type ListUsersResponse = z.infer<typeof ListUsersResponse>;

/** Replace a user's role assignments. Each granted role must be one the caller holds. */
export const UpdateUserRolesBody = z.object({ roles: z.array(RoleGrant) });
export type UpdateUserRolesBody = z.infer<typeof UpdateUserRolesBody>;

/** Deactivate (revoked) or reactivate (active) a membership. */
export const UpdateUserStatusBody = z.object({ status: z.enum(["active", "revoked"]) });
export type UpdateUserStatusBody = z.infer<typeof UpdateUserStatusBody>;

/** Set or reset a user's POS PIN (4–6 digits). Stored hashed; distributed per device at T20. */
export const SetPinBody = z.object({ pin: z.string().regex(/^\d{4,6}$/u) });
export type SetPinBody = z.infer<typeof SetPinBody>;

// --- Invitations ---------------------------------------------------------

export const InviteUserBody = z.object({
  email: z.string().email(),
  name: z.string().min(1).optional(),
  roleId: z.string().uuid(),
  /** Locations to scope the role to; omitted / empty = all locations. */
  locationIds: z.array(z.string().uuid()).optional(),
});
export type InviteUserBody = z.infer<typeof InviteUserBody>;

export const InvitationSummary = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  roleId: z.string(),
  locationIds: z.array(z.string()).nullable(),
  status: z.enum(["pending", "accepted", "cancelled"]),
  invitedBy: z.string(),
  expiresAt: z.string(),
  acceptedAt: z.string().nullable(),
});
export type InvitationSummary = z.infer<typeof InvitationSummary>;

export const ListInvitationsResponse = z.object({
  invitations: z.array(InvitationSummary),
});
export type ListInvitationsResponse = z.infer<typeof ListInvitationsResponse>;

/** Accept an invitation: the invitee sets a name and password against the link token. */
export const AcceptInvitationBody = z.object({
  token: z.string().min(1),
  name: z.string().min(1),
  password: z.string().min(1),
});
export type AcceptInvitationBody = z.infer<typeof AcceptInvitationBody>;

export const AcceptInvitationResponse = z.object({
  userId: z.string(),
  email: z.string(),
});
export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponse>;

// --- Roles (administration) ---------------------------------------------

export const RoleSummary = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isSystem: z.boolean(),
  maxLinePpm: z.number().int(),
  maxOrderPpm: z.number().int(),
  permissions: z.array(z.string()),
});
export type RoleSummary = z.infer<typeof RoleSummary>;

export const ListRolesResponse = z.object({ roles: z.array(RoleSummary) });
export type ListRolesResponse = z.infer<typeof ListRolesResponse>;

export const RoleIdParam = z.object({ roleId: z.string().uuid() });
export type RoleIdParam = z.infer<typeof RoleIdParam>;

const roleWriteFields = {
  name: z.string().min(1),
  description: z.string().optional(),
  maxLinePpm: z.number().int().min(0).max(1_000_000).default(0),
  maxOrderPpm: z.number().int().min(0).max(1_000_000).default(0),
  /** Assignable permission keys this role grants; each must be one the caller holds. */
  permissions: z.array(z.string()),
};

export const CreateRoleBody = z.object({
  key: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/u),
  ...roleWriteFields,
});
export type CreateRoleBody = z.infer<typeof CreateRoleBody>;

export const UpdateRoleBody = z.object(roleWriteFields);
export type UpdateRoleBody = z.infer<typeof UpdateRoleBody>;
