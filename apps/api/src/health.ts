import type { FastifyInstance } from "fastify";
import type { TenantDatabase } from "./db.js";

/**
 * Liveness and readiness endpoints (deliverables: health/readiness). These are
 * infrastructure routes: no tenant scope, no auth, no rate limit, and excluded
 * from the OpenAPI document. `/healthz` answers as long as the process is up;
 * `/readyz` additionally checks the database connection and returns 503 when a
 * dependency is down, so a load balancer can drain the instance.
 */
export function registerHealthRoutes(app: FastifyInstance, deps: { db: TenantDatabase }): void {
  app.get("/healthz", { schema: { hide: true } }, async () => ({ status: "ok" }));

  app.get("/readyz", { schema: { hide: true } }, async (_request, reply) => {
    try {
      await deps.db.ping();
    } catch (err) {
      app.log.error({ err }, "readiness check failed");
      return reply.code(503).send({ status: "unready", checks: { database: "down" } });
    }
    return { status: "ready", checks: { database: "up" } };
  });
}
