import { accessRoutes } from "./modules/access/index.js";
import { auditRoutes } from "./modules/audit/index.js";
import { catalogRoutes } from "./modules/catalog/index.js";
import { identityRoutes } from "./modules/identity/index.js";
import { impersonationRoutes } from "./modules/impersonation/index.js";
import { dataRoutes } from "./modules/import-export/index.js";
import { inventoryRoutes } from "./modules/inventory/index.js";
import { paymentsRoutes } from "./modules/payments/index.js";
import { pricingRoutes } from "./modules/pricing/index.js";
import { salesRoutes } from "./modules/sales/index.js";
import { settingsRoutes } from "./modules/settings/index.js";
import { shiftsRoutes } from "./modules/shifts/index.js";
import { syncRoutes } from "./modules/sync/index.js";
import { tenancyRoutes } from "./modules/tenancy/index.js";
import { usersRoutes } from "./modules/users/index.js";
import type { AnyRouteDef } from "./registry/define-route.js";

/**
 * The full set of registry routes, aggregated from each module's public
 * entrypoint. `app.ts` registers these on Fastify; `routes:check` validates
 * them. A module is wired in by adding its `*Routes` array here.
 *
 * `modules/example` is deliberately absent: it is the reference module the
 * pipeline tests register via `buildApp(config, { extraRoutes: exampleRoutes })`,
 * so it never ships as a live route.
 */
export const allRoutes: AnyRouteDef[] = [
  ...identityRoutes,
  ...tenancyRoutes,
  ...accessRoutes,
  ...auditRoutes,
  ...settingsRoutes,
  ...catalogRoutes,
  ...inventoryRoutes,
  ...salesRoutes,
  ...paymentsRoutes,
  ...shiftsRoutes,
  ...pricingRoutes,
  ...dataRoutes,
  ...usersRoutes,
  ...impersonationRoutes,
  ...syncRoutes,
];
