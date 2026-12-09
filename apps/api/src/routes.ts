import { accessRoutes } from "./modules/access/index.js";
import { auditRoutes } from "./modules/audit/index.js";
import { catalogRoutes } from "./modules/catalog/index.js";
import { exampleRoutes } from "./modules/example/index.js";
import { identityRoutes } from "./modules/identity/index.js";
import { dataRoutes } from "./modules/import-export/index.js";
import { pricingRoutes } from "./modules/pricing/index.js";
import { settingsRoutes } from "./modules/settings/index.js";
import { tenancyRoutes } from "./modules/tenancy/index.js";
import type { AnyRouteDef } from "./registry/define-route.js";

/**
 * The full set of registry routes, aggregated from each module's public
 * entrypoint. `app.ts` registers these on Fastify; `routes:check` validates
 * them. A module is wired in by adding its `*Routes` array here.
 */
export const allRoutes: AnyRouteDef[] = [
  ...exampleRoutes,
  ...identityRoutes,
  ...tenancyRoutes,
  ...accessRoutes,
  ...auditRoutes,
  ...settingsRoutes,
  ...catalogRoutes,
  ...pricingRoutes,
  ...dataRoutes,
];
