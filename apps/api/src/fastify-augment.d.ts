import "fastify";

/**
 * Route registry metadata carried on each route's `config` so it is
 * introspectable at runtime (and by future auth/telemetry). Set by
 * `registerRoute` from the {@link RouteDef}. `rateLimit` is contributed by
 * `@fastify/rate-limit`'s own type augmentation.
 */
declare module "fastify" {
  interface FastifyContextConfig {
    module?: string;
    permission?: string;
  }
}
