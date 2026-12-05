import {
  CurrentUserResponse,
  ListSessionsResponse,
  RevokeSessionBody,
  RevokeSessionResponse,
  type SessionInfo,
} from "@comdigit/contracts";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import { UnauthorizedError } from "../../errors.js";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";

/**
 * The `identity` module's routes in the API route registry (T07). The auth
 * flows themselves (sign-in, sign-up, verify, reset, 2FA) are served by Better
 * Auth at `/api/auth/*`; these registry routes expose the authenticated staff
 * user and let them see and revoke their own sessions, deriving identity from
 * the Better Auth session on the request (not from the tenant-stub headers).
 *
 * Every route is declared with rate class `auth` (acceptance criterion), so the
 * security plugin throttles them like the credential endpoints. The Better Auth
 * instance is read from the decorated Fastify instance (`request.server.auth`),
 * which keeps this an ordinary static `AnyRouteDef[]` that `routes:check` and
 * the OpenAPI emitter can validate without a running server.
 */

function authHeaders(request: FastifyRequest): Headers {
  return fromNodeHeaders(request.headers);
}

const meRoute = defineRoute({
  method: "GET",
  url: "/identity/me",
  module: "identity",
  permission: "identity.self.read",
  rateClass: "auth",
  summary: "Return the currently authenticated staff user.",
  schema: { response: CurrentUserResponse },
  handler: async (ctx) => {
    const session = await ctx.request.server.auth.api.getSession({
      headers: authHeaders(ctx.request),
    });
    if (!session) throw new UnauthorizedError("Not authenticated.");
    return {
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        emailVerified: session.user.emailVerified,
        twoFactorEnabled: session.user.twoFactorEnabled ?? false,
      },
    };
  },
});

const listSessionsRoute = defineRoute({
  method: "GET",
  url: "/identity/sessions",
  module: "identity",
  permission: "identity.self.read",
  rateClass: "auth",
  summary: "List the authenticated user's active sessions.",
  schema: { response: ListSessionsResponse },
  handler: async (ctx) => {
    const headers = authHeaders(ctx.request);
    const current = await ctx.request.server.auth.api.getSession({ headers });
    if (!current) throw new UnauthorizedError("Not authenticated.");
    const sessions = await ctx.request.server.auth.api.listSessions({ headers });
    const currentToken = current.session.token;
    const mapped: SessionInfo[] = sessions.map((s) => ({
      id: s.id,
      createdAt: new Date(s.createdAt).toISOString(),
      expiresAt: new Date(s.expiresAt).toISOString(),
      ipAddress: s.ipAddress ?? null,
      userAgent: s.userAgent ?? null,
      current: s.token === currentToken,
    }));
    return { sessions: mapped };
  },
});

const revokeSessionRoute = defineRoute({
  method: "POST",
  url: "/identity/sessions/revoke",
  module: "identity",
  permission: "identity.self.write",
  rateClass: "auth",
  summary: "Revoke one of the user's sessions, or every other session.",
  schema: { body: RevokeSessionBody, response: RevokeSessionResponse },
  handler: async (ctx, input) => {
    const headers = authHeaders(ctx.request);
    const session = await ctx.request.server.auth.api.getSession({ headers });
    if (!session) throw new UnauthorizedError("Not authenticated.");
    if (input.body.others) {
      await ctx.request.server.auth.api.revokeOtherSessions({ headers });
      return { revoked: true };
    }
    const result = await ctx.request.server.auth.api.revokeSession({
      headers,
      body: { token: input.body.token as string },
    });
    return { revoked: result.status };
  },
});

export const identityRoutes: AnyRouteDef[] = [
  meRoute,
  listSessionsRoute,
  revokeSessionRoute,
] as AnyRouteDef[];
