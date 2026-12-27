import { createHash } from "node:crypto";
import { isSelfServicePermission } from "@comdigit/modules";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import { type RequestIdentity, resolveIdentity, type TestIdentity } from "./context.js";
import type { TenantAccess, TenantDatabase } from "./db.js";
import { ForbiddenError, UnauthorizedError } from "./errors.js";
import { withIdempotency } from "./idempotency.js";
import { assertRequestLocations } from "./location-scope.js";
import type { Auth } from "./modules/identity/auth.js";
import { assertModuleAvailable } from "./modules/settings/index.js";
import { enforcePermission } from "./plugins/permission-guard.js";
import { rateLimitConfigFor } from "./plugins/rate-limit.js";
import type { AnyRouteDef, RouteContext } from "./registry/define-route.js";

/**
 * Turn a {@link AnyRouteDef} from the registry into a live Fastify route. This
 * is where the per-request pipeline (overview.md step 2–6) is assembled, in
 * order: resolve identity (401 without a session, unless the route is `public`)
 * → membership + permission guard, location limits → open the tenant transaction with
 * `SET LOCAL app.tenant_id` → (POST) Idempotency-Key → handler. Request and response are validated by the Zod type provider, so a
 * handler cannot emit a field its response schema does not declare.
 */

function headerList(request: FastifyRequest, name: string): string[] {
  const raw = request.headers[name];
  const value = Array.isArray(raw) ? raw.join(",") : raw;
  return value
    ? value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

function headerOne(request: FastifyRequest, name: string): string | undefined {
  const raw = request.headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

export function registerRoute(
  app: FastifyInstance,
  db: TenantDatabase,
  auth: Auth,
  config: AppConfig,
  def: AnyRouteDef,
  testIdentity?: TestIdentity,
): void {
  const identities = new WeakMap<FastifyRequest, RequestIdentity>();
  const schema: Record<string, unknown> = { response: { "2xx": def.schema.response } };
  if (def.schema.body) schema.body = def.schema.body;
  if (def.schema.query) schema.querystring = def.schema.query;
  if (def.schema.params) schema.params = def.schema.params;
  schema.summary = def.summary;
  schema.description = def.description;
  schema.tags = [def.module];

  app.route({
    method: def.method,
    url: def.url,
    schema,
    ...(def.bodyLimit ? { bodyLimit: def.bodyLimit } : {}),
    config: {
      rateLimit: rateLimitConfigFor(def.rateClass),
      module: def.module,
      permission: def.permission,
    },
    // Runs after the rate limiter (onRequest) and before the body is read, so an
    // unauthenticated caller learns nothing from body parsing or validation.
    preParsing: async (request: FastifyRequest) => {
      identities.set(
        request,
        await resolveIdentity(request, auth, config, {
          public: def.public === true,
          testIdentity,
        }),
      );
    },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const identity = identities.get(request);
      if (!identity) throw new UnauthorizedError();

      // Support impersonation (T12). When an authenticated platform admin
      // presents a live session token, the request acts *as* the target tenant
      // user (so RLS and the audit actor are the target) while the platform user
      // is recorded as the impersonator. Resolved before access so permissions
      // are the target's. No token, no admin, or an expired session → no change.
      let impersonatorUserId: string | undefined;
      const impToken = headerOne(request, "x-impersonation-token");
      if (identity.userId && impToken) {
        const tokenHash = createHash("sha256").update(impToken).digest("hex");
        const imp = await db.resolveImpersonation(identity.tenantId, identity.userId, tokenHash);
        if (imp) {
          impersonatorUserId = imp.impersonatorUserId;
          identity.userId = imp.targetUserId;
        }
      }

      // T08 membership gate + T09 RBAC. For an authenticated user we resolve, in
      // one query pass, whether they may act for this tenant and their effective
      // permission set / discount ceiling at the request's location. The result
      // is cached on the request so the guard check is an O(1) Set lookup.
      //
      // The `identity` module is exempt from the membership gate — a staff user
      // is authenticated before selecting an organisation. Only a `public` route
      // can get here without a user.
      let access: TenantAccess | undefined;
      if (identity.userId) {
        access = await db.resolveAccess(identity.tenantId, identity.userId, identity.locationId);
        if (def.module !== "identity" && !access.allowed) {
          throw new ForbiddenError("You have no active membership for this tenant.");
        }
        if (!identity.locationId && access.effectiveLocationId) {
          identity.locationId = access.effectiveLocationId;
        }

        // 2FA-by-role enforcement (T12; ADR-0009): when the instance requires it,
        // an Owner/Admin (holder of `roles.manage`) or platform admin cannot use
        // the app until TOTP 2FA is set up. Self-service routes stay open so they
        // can read their identity and reach the 2FA-setup flow; an active
        // impersonation is exempt (the platform admin's own 2FA already applied).
        if (
          config.auth.require2fa &&
          !impersonatorUserId &&
          !isSelfServicePermission(def.permission) &&
          def.module !== "identity" &&
          (access.isPlatformAdmin || access.permissions.has("roles.manage")) &&
          !access.twoFactorEnabled
        ) {
          throw new ForbiddenError(
            "Two-factor authentication must be set up before using the app.",
            "two_factor_required",
          );
        }
      }

      if (access || def.public !== true) {
        enforcePermission({
          module: def.module,
          permission: def.permission,
          access,
          deny: headerList(request, "x-deny-permissions"),
        });
        // The guard covered the header's location; this covers the ones named in
        // the request itself.
        if (access && def.module !== "identity") {
          assertRequestLocations(
            { access, permission: def.permission },
            request.body,
            request.query,
            request.params,
          );
        }
      }

      const input = {
        body: request.body,
        query: request.query,
        params: request.params,
      } as never;

      const idempotencyKey =
        def.method === "POST" ? headerOne(request, "idempotency-key") : undefined;

      return db.runInTenantTx(identity, async (tx) => {
        const ctx: RouteContext = {
          tx,
          tenantId: identity.tenantId,
          userId: identity.userId,
          impersonatorUserId,
          locationId: identity.locationId,
          permission: def.permission,
          access,
          request,
          reply,
        };

        // T10 module guard: a licensable module must be licensed + enabled for
        // the tenant, or its routes return 403, public or not. Always-on modules
        // are never gated. Runs inside the request tx (RLS-scoped).
        await assertModuleAvailable(tx, identity.tenantId, def.module);

        if (idempotencyKey) {
          const outcome = await withIdempotency(
            tx,
            idempotencyKey,
            def.method,
            request.url,
            request.body,
            async () => {
              const body = await def.handler(ctx, input);
              const statusCode =
                reply.statusCode >= 200 && reply.statusCode < 300 ? reply.statusCode : 200;
              return { statusCode, body };
            },
          );
          reply.code(outcome.statusCode);
          if (outcome.replayed) reply.header("idempotent-replayed", "true");
          return outcome.body;
        }

        return def.handler(ctx, input);
      });
    },
  });
}

export function registerRoutes(
  app: FastifyInstance,
  db: TenantDatabase,
  auth: Auth,
  config: AppConfig,
  routes: readonly AnyRouteDef[],
  testIdentity?: TestIdentity,
): void {
  for (const def of routes) registerRoute(app, db, auth, config, def, testIdentity);
}
