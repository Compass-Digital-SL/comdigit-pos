import {
  CreateRoleBody,
  GenericOk,
  ListRolesResponse,
  MyPermissionsResponse,
  OverrideConsumeBody,
  OverrideConsumeResponse,
  OverrideRequestBody,
  OverrideRequestResponse,
  RoleIdParam,
  RoleSummary,
  UpdateRoleBody,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import { createRole, deleteRole, listRoles, updateRole } from "./roles.js";
import { consumeOverride, myPermissions, requestOverride } from "./service.js";

/**
 * The `access` module's routes (T09): the caller's own effective permissions and
 * the manager override request/consume flow. `/me/permissions` and the override
 * endpoints are self-service (any authenticated member may call them — the
 * override's authority is the supervisor's credentials and the token itself, not
 * the caller's role). Role and assignment administration UI is T12.
 */

const myPermissionsRoute = defineRoute({
  method: "GET",
  url: "/me/permissions",
  module: "access",
  permission: "access.me.read",
  rateClass: "read",
  summary: "Return the authenticated member's effective permissions and discount limits.",
  schema: { response: MyPermissionsResponse },
  handler: async (ctx) => myPermissions(ctx),
});

const requestOverrideRoute = defineRoute({
  method: "POST",
  url: "/access/overrides/request",
  module: "access",
  permission: "access.override.request",
  rateClass: "auth",
  summary: "Request a single-use manager override token (supervisor authenticates).",
  schema: { body: OverrideRequestBody, response: OverrideRequestResponse },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return requestOverride(ctx, input.body);
  },
});

const consumeOverrideRoute = defineRoute({
  method: "POST",
  url: "/access/overrides/consume",
  module: "access",
  permission: "access.override.request",
  rateClass: "write",
  summary: "Consume (verify + mark used) a manager override token.",
  schema: { body: OverrideConsumeBody, response: OverrideConsumeResponse },
  handler: async (ctx, input) => consumeOverride(ctx, input.body),
});

const listRolesRoute = defineRoute({
  method: "GET",
  url: "/roles",
  module: "roles",
  permission: "roles.manage",
  rateClass: "read",
  summary: "List the tenant's roles (system + custom) with their permissions.",
  schema: { response: ListRolesResponse },
  handler: async (ctx) => listRoles(ctx),
});

const createRoleRoute = defineRoute({
  method: "POST",
  url: "/roles",
  module: "roles",
  permission: "roles.manage",
  rateClass: "write",
  summary: "Create a custom role (escalation-guarded: only permissions the caller holds).",
  schema: { body: CreateRoleBody, response: RoleSummary },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return createRole(ctx, input.body);
  },
});

const updateRoleRoute = defineRoute({
  method: "PUT",
  url: "/roles/:roleId",
  module: "roles",
  permission: "roles.manage",
  rateClass: "write",
  summary: "Edit a custom role (system roles are read-only).",
  schema: { params: RoleIdParam, body: UpdateRoleBody, response: RoleSummary },
  handler: async (ctx, input) => updateRole(ctx, input.params.roleId, input.body),
});

const deleteRoleRoute = defineRoute({
  method: "DELETE",
  url: "/roles/:roleId",
  module: "roles",
  permission: "roles.manage",
  rateClass: "write",
  summary: "Delete an unassigned custom role.",
  schema: { params: RoleIdParam, response: GenericOk },
  handler: async (ctx, input) => deleteRole(ctx, input.params.roleId),
});

export const accessRoutes: AnyRouteDef[] = [
  myPermissionsRoute,
  requestOverrideRoute,
  consumeOverrideRoute,
  listRolesRoute,
  createRoleRoute,
  updateRoleRoute,
  deleteRoleRoute,
] as AnyRouteDef[];
