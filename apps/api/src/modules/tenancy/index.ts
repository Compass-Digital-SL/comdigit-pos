/**
 * The `tenancy` module (T08) — tenants, locations, terminals and memberships.
 * Public surface only: its routes and its service interface. Other modules may
 * import from here; they must never reach into `./service.js` internals or the
 * module's tables directly (enforced by the module-boundary lint).
 */
export { tenancyRoutes } from "./routes.js";
export {
  createLocation,
  createTerminal,
  getLocation,
  getTerminal,
  LOCATION_CREATED,
  listLocations,
  listTerminals,
  TERMINAL_CREATED,
} from "./service.js";
