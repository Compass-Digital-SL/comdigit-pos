import { describe, expect, it } from "vitest";
import { z } from "zod";
import { allRoutes } from "./routes.js";

/**
 * `assertRequestLocations` checks `locationId` / `locationIds` on every route. A
 * location under any other name is not checked, so its service must do it (see
 * `location-scope.ts`). List the field here once it does.
 */
const CHECKED_IN_SERVICE = [
  // A location or terminal id, depending on `scope`: `setSettings`.
  "PUT /settings/:module scopeId",
  // `createTransfer` checks the source; the destination may be any location.
  "POST /inventory/transfers fromLocationId",
  "POST /inventory/transfers toLocationId",
  // Sales reads (T23) are a terminal filter within the actor's permitted locations:
  // `listSales` / `receiptGaps` scope every row by `permittedLocations(ctx)`.
  "GET /sales terminalId",
  "GET /sales/receipt-gaps terminalId",
  // Returns reads (T24): a terminal filter within the actor's permitted
  // locations — `listReturns` scopes every row by `permittedLocations(ctx)`.
  "GET /sale-returns terminalId",
  // Shifts (T25): `listShifts` scopes every row by `permittedLocations(ctx)`.
  "GET /shifts terminalId",
  // Device sync endpoints (T20): the terminal is the device's own id. The device
  // routes reject a body terminal that is not the authenticated token's terminal;
  // the back-office routes assert the terminal's location is allowed for the actor.
  "POST /sync/v1/push terminalId",
  "POST /sync/v1/health terminalId",
  "POST /sync/devices/:terminalId/pairing-code terminalId",
  "GET /sync/devices/:terminalId terminalId",
  "POST /sync/devices/:terminalId/revoke terminalId",
];

/**
 * Names that can carry a location or terminal **id**. `terminalId` is matched;
 * `terminalSeq` (a sequence number, not an id) is deliberately not.
 */
const SUSPECT = /location|branch|warehouse|terminalId|scopeId/i;

function fieldNames(schema: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(schema)) for (const s of schema) fieldNames(s, out);
  else if (schema !== null && typeof schema === "object") {
    for (const [key, value] of Object.entries(schema)) {
      if (key === "properties") for (const name of Object.keys(value as object)) out.add(name);
      fieldNames(value, out);
    }
  }
  return out;
}

describe("location fields in requests", () => {
  const fields = allRoutes.flatMap((route) =>
    [route.schema.body, route.schema.query, route.schema.params].flatMap((schema) =>
      schema
        ? [...fieldNames(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }))].map(
            (name) => ({ name, id: `${route.method} ${route.url} ${name}` }),
          )
        : [],
    ),
  );

  it("finds the fields the shared check covers", () => {
    const ids = fields.map((f) => f.id);
    expect(ids).toContain("POST /inventory/movements locationId");
    expect(ids).toContain("POST /users/invite locationIds");
  });

  it("every other location field is checked by its service", () => {
    const unchecked = fields
      .filter((f) => SUSPECT.test(f.name) && !/^locationIds?$/.test(f.name))
      .map((f) => f.id);
    expect(unchecked).toEqual(CHECKED_IN_SERVICE);
  });
});
