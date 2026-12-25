import {
  AcceptInvitationBody,
  AcceptInvitationResponse,
  GenericOk,
  InvitationIdParam,
  InvitationSummary,
  InviteUserBody,
  ListInvitationsResponse,
  ListUsersResponse,
  SetPinBody,
  UpdateUserRolesBody,
  UpdateUserStatusBody,
  UserIdParam,
  UserSummary,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import {
  acceptInvitation,
  cancelInvitation,
  inviteUser,
  listInvitations,
  listUsers,
  resendInvitation,
  resetTwoFactor,
  setPin,
  updateUserRoles,
  updateUserStatus,
} from "./service.js";

/**
 * The `users` module routes (T12). Administration is gated by `users.manage`;
 * the privilege-escalation rule (a caller may only grant roles whose
 * permissions they hold) is enforced in the service. Accepting an invitation is
 * self-service — the invitee has no membership yet (often no session), so the
 * guard lets it through on the `users.invite.accept` self-service permission.
 */

const listUsersRoute = defineRoute({
  method: "GET",
  url: "/users",
  module: "users",
  permission: "users.manage",
  rateClass: "read",
  summary: "List the tenant's staff users with their roles and status.",
  schema: { response: ListUsersResponse },
  handler: async (ctx) => listUsers(ctx),
});

const inviteUserRoute = defineRoute({
  method: "POST",
  url: "/users/invite",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Invite a staff user by email with a role and location scope.",
  schema: { body: InviteUserBody, response: InvitationSummary },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return inviteUser(ctx, input.body);
  },
});

const listInvitationsRoute = defineRoute({
  method: "GET",
  url: "/invitations",
  module: "users",
  permission: "users.manage",
  rateClass: "read",
  summary: "List invitations (pending and recent).",
  schema: { response: ListInvitationsResponse },
  handler: async (ctx) => listInvitations(ctx),
});

const resendInvitationRoute = defineRoute({
  method: "POST",
  url: "/invitations/:invitationId/resend",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Re-issue a pending invitation's link and resend the email.",
  schema: { params: InvitationIdParam, response: InvitationSummary },
  handler: async (ctx, input) => resendInvitation(ctx, input.params.invitationId),
});

const cancelInvitationRoute = defineRoute({
  method: "POST",
  url: "/invitations/:invitationId/cancel",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Cancel a pending invitation.",
  schema: { params: InvitationIdParam, response: InvitationSummary },
  handler: async (ctx, input) => cancelInvitation(ctx, input.params.invitationId),
});

const acceptInvitationRoute = defineRoute({
  method: "POST",
  url: "/invitations/accept",
  module: "users",
  permission: "users.invite.accept",
  public: true, // the invitee has no account yet; the emailed token is the credential
  rateClass: "auth",
  summary: "Accept an invitation: create the account and activate the membership.",
  schema: { body: AcceptInvitationBody, response: AcceptInvitationResponse },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return acceptInvitation(ctx, input.body);
  },
});

const updateUserRolesRoute = defineRoute({
  method: "PUT",
  url: "/users/:userId/roles",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Replace a user's role assignments (escalation-guarded).",
  schema: { params: UserIdParam, body: UpdateUserRolesBody, response: UserSummary },
  handler: async (ctx, input) => updateUserRoles(ctx, input.params.userId, input.body),
});

const updateUserStatusRoute = defineRoute({
  method: "POST",
  url: "/users/:userId/status",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Deactivate or reactivate a user (deactivation revokes sessions and PINs).",
  schema: { params: UserIdParam, body: UpdateUserStatusBody, response: UserSummary },
  handler: async (ctx, input) => updateUserStatus(ctx, input.params.userId, input.body),
});

const resetTwoFactorRoute = defineRoute({
  method: "POST",
  url: "/users/:userId/reset-2fa",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Reset a user's two-factor enrolment (forces re-setup).",
  schema: { params: UserIdParam, response: GenericOk },
  handler: async (ctx, input) => resetTwoFactor(ctx, input.params.userId),
});

const setPinRoute = defineRoute({
  method: "POST",
  url: "/users/:userId/pin",
  module: "users",
  permission: "users.manage",
  rateClass: "write",
  summary: "Set or reset a user's POS PIN (stored hashed; distributed per device at T20).",
  schema: { params: UserIdParam, body: SetPinBody, response: GenericOk },
  handler: async (ctx, input) => setPin(ctx, input.params.userId, input.body),
});

export const usersRoutes: AnyRouteDef[] = [
  listUsersRoute,
  inviteUserRoute,
  listInvitationsRoute,
  resendInvitationRoute,
  cancelInvitationRoute,
  acceptInvitationRoute,
  updateUserRolesRoute,
  updateUserStatusRoute,
  resetTwoFactorRoute,
  setPinRoute,
] as AnyRouteDef[];
