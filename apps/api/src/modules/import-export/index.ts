/**
 * The `data` module (T16) — import/export and data migration tooling. Public
 * surface: its routes, the entity adapter registry (so T17/T18/T31/T32 plug in
 * stock/serial/batch/supplier/credit/loyalty adapters against the same
 * framework and wizard) and the entity specs. Other modules import from here,
 * never from `./service.js` internals.
 */
export { ADAPTERS, type EntityAdapter, entityAdapter } from "./adapters.js";
export { ENTITY_SPECS, entitySpec } from "./entities.js";
export { dataRoutes } from "./routes.js";
export { readXlsx, writeXlsx } from "./xlsx.js";
