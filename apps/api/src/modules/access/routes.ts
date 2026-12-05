import {
  MyPermissionsResponse,
  OverrideConsumeBody,
  OverrideConsumeResponse,
  OverrideRequestBody,
  OverrideRequestResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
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

export const accessRoutes: AnyRouteDef[] = [
  myPermissionsRoute,
  requestOverrideRoute,
  consumeOverrideRoute,
] as AnyRouteDef[];
