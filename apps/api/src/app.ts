import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { uuidv7 } from "uuidv7";
import type { AppConfig } from "./config.js";
import { TenantDatabase } from "./db.js";
import { registerErrorHandler } from "./errors.js";
import { registerHealthRoutes } from "./health.js";
import { loggerOptions } from "./logger.js";
import { openapiPlugin } from "./plugins/openapi.js";
import { rateLimitPlugin } from "./plugins/rate-limit.js";
import { securityPlugin } from "./plugins/security.js";
import { registerRoutes } from "./register-routes.js";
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
}

export async function buildApp(config: AppConfig): Promise<BuiltApp> {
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
  registerRoutes(app, db, allRoutes);

  app.addHook("onClose", async () => {
    await db.close();
  });

  return { app, db };
}
