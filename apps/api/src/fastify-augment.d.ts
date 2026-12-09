import "fastify";
import type { TenantDatabase } from "./db.js";
import type { ImageStore } from "./modules/catalog/index.js";
import type { Auth } from "./modules/identity/auth.js";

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

  /** The Better Auth instance, decorated onto the app in `buildApp` (T07). */
  interface FastifyInstance {
    auth: Auth;
    /** The Ed25519 public key material used to verify installed licences (T10). */
    licenceVerifyKey: string;
    /** Object storage for product images (T13); in-memory by default, overridable. */
    imageStore: ImageStore;
    /** The tenant-scoped database (T16): background import commit opens its own txs. */
    tenantDb: TenantDatabase;
  }
}
