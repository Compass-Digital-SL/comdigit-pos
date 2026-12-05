import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import { resolveIdentity } from "./context.js";
import type { TenantDatabase } from "./db.js";
import { ForbiddenError } from "./errors.js";
import { withIdempotency } from "./idempotency.js";
import type { Auth } from "./modules/identity/auth.js";
import { stubPermissionGuard } from "./plugins/permission-guard.js";
import { rateLimitConfigFor } from "./plugins/rate-limit.js";
import type { AnyRouteDef, RouteContext } from "./registry/define-route.js";

/**
 * Turn a {@link AnyRouteDef} from the registry into a live Fastify route. This
 * is where the per-request pipeline (overview.md step 2–6) is assembled, in
 * order: resolve identity (stub) → permission guard (stub) → open the tenant
 * transaction with `SET LOCAL app.tenant_id` → (POST) Idempotency-Key →
 * handler. Request and response are validated by the Zod type provider, so a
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
): void {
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
    config: {
      rateLimit: rateLimitConfigFor(def.rateClass),
      module: def.module,
      permission: def.permission,
    },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const identity = await resolveIdentity(request, auth, config);
      stubPermissionGuard(identity, def.permission, headerList(request, "x-deny-permissions"));

      // T08 membership gate: an authenticated user must have an active
      // membership of the resolved tenant (or be a platform admin) to use a
      // tenant-scoped route. The `identity` module is exempt — a staff user is
      // authenticated before selecting an organisation, so `/identity/*` must
      // work without a membership. When no user is resolved (the legacy header
      // stub still used by tests), the gate is skipped exactly as before.
      if (def.module !== "identity" && identity.userId) {
        const access = await db.resolveAccess(identity.tenantId, identity.userId);
        if (!access.allowed) {
          throw new ForbiddenError("You have no active membership for this tenant.");
        }
        if (!identity.locationId && access.defaultLocationId) {
          identity.locationId = access.defaultLocationId;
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
          locationId: identity.locationId,
          request,
          reply,
        };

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
): void {
  for (const def of routes) registerRoute(app, db, auth, config, def);
}
