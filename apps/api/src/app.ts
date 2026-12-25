import { openSql, type Sql } from "@comdigit/db";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { uuidv7 } from "uuidv7";
import { registerAuthRoutes } from "./auth-mount.js";
import type { AppConfig } from "./config.js";
import type { TestIdentity } from "./context.js";
import { TenantDatabase } from "./db.js";
import { registerErrorHandler } from "./errors.js";
import { registerHealthRoutes } from "./health.js";
import { loggerOptions } from "./logger.js";
import { type ImageStore, InMemoryImageStore } from "./modules/catalog/index.js";
import { type Auth, createAuth } from "./modules/identity/auth.js";
import { createEmailAdapter } from "./modules/notifications/email/index.js";
import type { EmailAdapter } from "./modules/notifications/email/types.js";
import { openapiPlugin } from "./plugins/openapi.js";
import { rateLimitPlugin } from "./plugins/rate-limit.js";
import { securityPlugin } from "./plugins/security.js";
import { registerRoutes } from "./register-routes.js";
import type { AnyRouteDef } from "./registry/define-route.js";
import { allRoutes } from "./routes.js";

/**
 * Build the HTTP API (overview.md request flow). Assembles, in order: logging
 * with redaction + request ids, the RFC 9457 error handler, security headers /
 * CORS / CSRF, per-route rate limiting, OpenAPI generation, health endpoints,
 * and the registry routes (each wrapped in the tenant-transaction + idempotency
 * pipeline). The returned `db` is owned by the app and closed on `app.close()`.
 */
export interface BuiltApp {
  app: FastifyInstance;
  db: TenantDatabase;
  auth: Auth;
}

/** Test seams: supply an email adapter and/or extra registry routes. */
export interface BuildAppOverrides {
  email?: EmailAdapter;
  /** Extra routes appended to the registry (used by tests to exercise the guard). */
  extraRoutes?: AnyRouteDef[];
  /** Product-image object store (T13); defaults to an in-memory store. */
  imageStore?: ImageStore;
  /** Names the caller when there is no session. Tests only: refused in production. */
  testIdentity?: TestIdentity;
}

export async function buildApp(
  config: AppConfig,
  overrides: BuildAppOverrides = {},
): Promise<BuiltApp> {
  if (config.isProduction && overrides.testIdentity) {
    throw new Error("testIdentity is a test seam and cannot be used in production.");
  }

  const app = Fastify({
    logger: loggerOptions(config.logLevel),
    genReqId: () => uuidv7(),
    requestIdHeader: false, // always generate our own id; never trust a client header
    bodyLimit: config.bodyLimit,
    trustProxy: true, // behind Caddy/Cloudflare (ADR-0003/T06)
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = new TenantDatabase(config.databaseUrl);

  // Better Auth queries its own (RLS-free) tables directly, so it needs a raw
  // app-role connection, not the tenant-scoped TenantDatabase. Kept small; it
  // connects lazily, so building the app (e.g. for OpenAPI emit) needs no DB.
  const authSql: Sql = openSql(config.databaseUrl, { max: 5 });
  const email = overrides.email ?? createEmailAdapter(config.email);
  const auth = createAuth({ config, sql: authSql, email });
  // Expose the Better Auth instance to registry route handlers.
  app.decorate("auth", auth);
  // The app configuration, for handlers that need instance-level settings
  // (invite link base URL, 2FA-by-role enforcement flag — T12).
  app.decorate("appConfig", config);
  // The email adapter, for handlers that send mail outside Better Auth's own
  // flows (staff invitations — T12).
  app.decorate("emailAdapter", email);
  // The licence verification key (T10): embedded by default, pinnable per instance.
  app.decorate("licenceVerifyKey", config.licencePublicKey);
  // Product-image object store (T13): in-memory by default; a cell wires S3.
  app.decorate("imageStore", overrides.imageStore ?? new InMemoryImageStore());
  // The tenant-scoped database (T16): import commit runs as a background task
  // that opens its own per-batch transactions, so route handlers reach it here.
  app.decorate("tenantDb", db);

  // Echo the request id so clients and logs can correlate.
  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    return payload;
  });

  registerErrorHandler(app, { isProduction: config.isProduction });

  await app.register(securityPlugin, { config });
  await app.register(rateLimitPlugin);
  await app.register(openapiPlugin);

  registerHealthRoutes(app, { db });
  // Better Auth's own endpoints (sign-in/up, verify, reset, 2FA, sessions).
  registerAuthRoutes(app, auth, config);
  // The registry routes (`allRoutes` + test-only extras), each wrapped in the request pipeline.
  registerRoutes(
    app,
    db,
    auth,
    config,
    [...allRoutes, ...(overrides.extraRoutes ?? [])],
    overrides.testIdentity,
  );

  app.addHook("onClose", async () => {
    await db.close();
    await authSql.end();
  });

  return { app, db, auth };
}
