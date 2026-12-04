/**
 * The `example` module — the reference for every bounded context (ADR-0002).
 * Public surface only: its routes and its service interface. Other modules may
 * import from here; they must never reach into `./service.js` internals or the
 * module's tables directly (enforced by the module-boundary lint).
 */
export { exampleRoutes } from "./routes.js";
export * from "./schemas.js";
export { createItem, EXAMPLE_ITEM_CREATED, getItem, listItems } from "./service.js";
