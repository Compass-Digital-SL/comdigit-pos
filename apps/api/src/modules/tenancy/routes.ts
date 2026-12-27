import {
  CreateLocation,
  CreateLocationResponse,
  CreateTerminal,
  CreateTerminalResponse,
  ListLocationsResponse,
  ListTerminalsResponse,
  LocationResponse,
  TenancyResourceParams,
  TerminalResponse,
} from "@comdigit/contracts";
import { assertLocationAllowed } from "../../location-scope.js";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import { assertCreateWithinLicence } from "../settings/index.js";
import {
  createLocation,
  createTerminal,
  getLocation,
  getTerminal,
  LOCATION_CREATED,
  listLocations,
  listTerminals,
  TERMINAL_CREATED,
} from "./service.js";

/**
 * The `tenancy` module's routes (T08): read and create for locations and
 * terminals. Create-only is deliberate — terminal enrolment (activate/revoke)
 * is T20, and tenant/membership administration is the back office (T12). Every
 * route declares its module, permission, rate class and request/response
 * schemas (permissions enforced from T09).
 */

const listLocationsRoute = defineRoute({
  method: "GET",
  url: "/tenancy/locations",
  module: "tenancy",
  permission: "tenancy.location.read",
  rateClass: "read",
  summary: "List the tenant's locations.",
  schema: { response: ListLocationsResponse },
  handler: async (ctx) => ({ locations: await listLocations(ctx) }),
});

const getLocationRoute = defineRoute({
  method: "GET",
  url: "/tenancy/locations/:id",
  module: "tenancy",
  permission: "tenancy.location.read",
  rateClass: "read",
  summary: "Get one location by id.",
  schema: { params: TenancyResourceParams, response: LocationResponse },
  handler: async (ctx, input) => {
    const location = await getLocation(ctx.tx, input.params.id);
    assertLocationAllowed(ctx, location.id);
    return { location };
  },
});

const createLocationRoute = defineRoute({
  method: "POST",
  url: "/tenancy/locations",
  module: "tenancy",
  permission: "tenancy.location.write",
  rateClass: "write",
  summary: "Create a location (supports Idempotency-Key; emits an outbox event).",
  schema: { body: CreateLocation, response: CreateLocationResponse },
  handler: async (ctx, input) => {
    assertLocationAllowed(ctx, null);
    await assertCreateWithinLicence(ctx, "location");
    ctx.reply.code(201);
    const location = await createLocation(ctx.tx, input.body);
    return { location, event: { topic: LOCATION_CREATED } };
  },
});

const listTerminalsRoute = defineRoute({
  method: "GET",
  url: "/tenancy/terminals",
  module: "tenancy",
  permission: "tenancy.terminal.read",
  rateClass: "read",
  summary: "List the tenant's terminals.",
  schema: { response: ListTerminalsResponse },
  handler: async (ctx) => ({ terminals: await listTerminals(ctx) }),
});

const getTerminalRoute = defineRoute({
  method: "GET",
  url: "/tenancy/terminals/:id",
  module: "tenancy",
  permission: "tenancy.terminal.read",
  rateClass: "read",
  summary: "Get one terminal by id.",
  schema: { params: TenancyResourceParams, response: TerminalResponse },
  handler: async (ctx, input) => {
    const terminal = await getTerminal(ctx.tx, input.params.id);
    assertLocationAllowed(ctx, terminal.locationId);
    return { terminal };
  },
});

const createTerminalRoute = defineRoute({
  method: "POST",
  url: "/tenancy/terminals",
  module: "tenancy",
  permission: "tenancy.terminal.write",
  rateClass: "write",
  summary:
    "Create a terminal tied to a location (supports Idempotency-Key; emits an outbox event).",
  schema: { body: CreateTerminal, response: CreateTerminalResponse },
  handler: async (ctx, input) => {
    await assertCreateWithinLicence(ctx, "terminal");
    ctx.reply.code(201);
    const terminal = await createTerminal(ctx.tx, input.body);
    return { terminal, event: { topic: TERMINAL_CREATED } };
  },
});

export const tenancyRoutes: AnyRouteDef[] = [
  listLocationsRoute,
  getLocationRoute,
  createLocationRoute,
  listTerminalsRoute,
  getTerminalRoute,
  createTerminalRoute,
] as AnyRouteDef[];
