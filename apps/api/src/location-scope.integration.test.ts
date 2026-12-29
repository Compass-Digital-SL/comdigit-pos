import { assignRole, type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { headerIdentity, insertUser, testConfig } from "./test-support.js";

/**
 * T09 acceptance "location-scoped roles can't read or write other locations'
 * data", on every route that names, lists or addresses a record by location. The
 * scoped callers always send their own location in `x-location-id`, so the header
 * check alone would let each of these through.
 */

type Method = "GET" | "POST" | "PUT" | "PATCH";
type Res = Awaited<ReturnType<typeof req>>;

let customer: TestCustomer;
let sql: Sql;
let app: FastifyInstance;

const tenantId = uuidv7();
const uOwner = uuidv7();
const uAdminA = uuidv7(); // every assignable permission, at A only
const uStockA = uuidv7(); // stock keeper at A only
const uStockBoth = uuidv7(); // stock keeper at A and, separately, at B
const uMixed = uuidv7(); // cashier everywhere, stock keeper at A
const uStaffB = uuidv7(); // cashier at B: the target of role edits
const uRoleEditor = uuidv7(); // edits roles everywhere, every other permission at A only

let locA: string;
let locB: string;
let terminalA: string;
let terminalB: string;
let variantId: string;
let batchId: string;
let cashierRoleId: string;
const serial = { a: "", b: "", none: "", moving: "" };
const price = { a: "", b: "", all: "" };
const conflict = { a: "", b: "" };

function req(
  method: Method,
  url: string,
  opts: { user: string; location?: string; payload?: unknown; headers?: Record<string, string> },
) {
  const headers: Record<string, string> = {
    "x-tenant-id": tenantId,
    "x-user-id": opts.user,
    ...opts.headers,
  };
  if (opts.location) headers["x-location-id"] = opts.location;
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

/** As the owner, asserting success. */
async function own(method: Method, url: string, payload?: unknown) {
  const res = await req(method, url, { user: uOwner, payload });
  expect(res.statusCode, `${method} ${url}: ${res.body}`).toBeLessThan(300);
  return res.json();
}

const movement = (locationId: string, extra: Record<string, unknown> = {}) => ({
  movements: [{ variantId, locationId, qtyMilli: 1000, reason: "grn", ...extra }],
});

async function levelAt(locationId: string): Promise<number> {
  const q = `variantId=${variantId}&locationId=${locationId}`;
  return (await own("GET", `/inventory/levels/one?${q}`)).level.qtyMilli;
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  sql = customer.app();
  for (const id of [uOwner, uAdminA, uStockA, uStockBoth, uMixed, uStaffB, uRoleEditor]) {
    await insertUser(sql, id);
  }
  const seeded = await seedDemoTenant(sql, {
    tenantId,
    name: "Acme",
    members: [
      { userId: uOwner, roleKeys: ["owner"] },
      { userId: uAdminA, roleKeys: ["admin"], roleLocationCode: "MAIN" },
      { userId: uStockA, roleKeys: ["stock_keeper"], roleLocationCode: "MAIN" },
      { userId: uStockBoth, roleKeys: ["stock_keeper"], roleLocationCode: "MAIN" },
      { userId: uMixed, roleKeys: ["cashier"] },
      { userId: uStaffB, roleKeys: ["cashier"], roleLocationCode: "BR01" },
      { userId: uRoleEditor, roleKeys: ["admin"], roleLocationCode: "MAIN" },
    ],
  });
  locA = seeded.locationIdsByCode.MAIN as string;
  locB = seeded.locationIdsByCode.BR01 as string;
  terminalA = seeded.terminalIdsByCode["MAIN-01"] as string;
  terminalB = seeded.terminalIdsByCode["BR01-01"] as string;
  await assignRole(sql, tenantId, {
    userId: uStockBoth,
    roleKey: "stock_keeper",
    locationId: locB,
  });
  await assignRole(sql, tenantId, { userId: uMixed, roleKey: "stock_keeper", locationId: locA });
  const modules = ["multi-location", "batches-expiry", "serials-warranty"];
  await seedLicence(sql, tenantId, seedLicenceDoc({ modules }));

  ({ app } = await buildApp(testConfig(customer.creds.roles.app.url, { multiTenant: true }), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  const product = await own("POST", "/catalog/products", {
    sku: "P1",
    name: "Phone",
    trackBatch: true,
  });
  variantId = (await own("GET", `/catalog/variants?productId=${product.product.id}`)).variants[0]
    .id;
  batchId = (await own("POST", "/inventory/batches", { variantId, lotNo: "L1" })).batch.id;
  for (const loc of [locA, locB]) {
    await own("POST", "/inventory/movements", movement(loc, { batchId, unitCostMinor: 500 }));
    await own(
      "POST",
      "/inventory/movements",
      movement(loc, { qtyMilli: -100, reason: "sale", batchId }),
    ); // prettier-ignore
    await own("PUT", "/inventory/reorder-points", {
      variantId,
      locationId: loc,
      reorderPointMilli: 50_000,
      reorderQtyMilli: 1000,
    });
  }
  // A second variant is oversold at both locations.
  const p2 = await own("POST", "/catalog/products", { sku: "P2", name: "Case" });
  const v2 = (await own("GET", `/catalog/variants?productId=${p2.product.id}`)).variants[0].id;
  for (const loc of [locA, locB]) {
    await own("POST", "/inventory/movements", {
      movements: [{ variantId: v2, locationId: loc, qtyMilli: -1000, reason: "sale" }],
    });
  }

  for (const [key, locationId] of [
    ["a", locA],
    ["b", locB],
    ["none", undefined],
    ["moving", locA],
  ] as const) {
    const body = { variantId, serial: `SN-${key}`, ...(locationId ? { locationId } : {}) };
    serial[key] = (await own("POST", "/inventory/serials", body)).serial.id;
  }
  // One serial that was received at B and is now at A: its history spans both.
  await own("POST", "/inventory/movements", movement(locB, { serialId: serial.a }));
  await own("POST", "/inventory/movements", movement(locA, { serialId: serial.a }));

  for (const [key, locationId] of [
    ["a", locA],
    ["b", locB],
    ["all", null],
  ] as const) {
    price[key] = (
      await own("POST", "/pricing/prices", { variantId, locationId, unitPrice: 1000 })
    ).price.id;
  }
  await asTenant(sql, tenantId, async (tx) => {
    for (const key of ["a", "b"] as const) {
      const rows = (await tx`
        insert into serial_conflicts (tenant_id, serial, serial_id, reason)
        values (${tenantId}, ${`SN-${key}`}, ${serial[key]}, 'double_sale') returning id
      `) as unknown as { id: string }[];
      conflict[key] = rows[0]?.id as string;
    }
    const role = (await tx`select id from roles where key = 'cashier'`) as unknown as {
      id: string;
    }[];
    cashierRoleId = role[0]?.id as string;
  });
}, 120_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("regression: own location in the header, another in the request", () => {
  it("a stock keeper at A cannot change or read B's stock", async () => {
    const before = await levelAt(locB);
    const adjust = await req("POST", "/inventory/adjust", {
      user: uStockA,
      location: locA,
      payload: { variantId, locationId: locB, qtyMilli: 5000, reason: "adjustment" },
    });
    expect(adjust.statusCode).toBe(403);
    expect(adjust.json().code).toBe("forbidden");
    const read = await req(
      "GET",
      `/inventory/levels/one?variantId=${variantId}&locationId=${locB}`,
      { user: uStockA, location: locA },
    );
    expect(read.statusCode).toBe(403);
    expect(await levelAt(locB)).toBe(before);
  });

  it("one line for B refuses the whole batch of movements", async () => {
    const before = await levelAt(locA);
    const res = await req("POST", "/inventory/movements", {
      user: uStockA,
      location: locA,
      payload: { movements: [...movement(locA).movements, ...movement(locB).movements] },
    });
    expect(res.statusCode).toBe(403);
    expect(await levelAt(locA)).toBe(before);
  });
});

/**
 * Every route that takes a location or a record that belongs to one. `at` builds
 * the request for a location; the scoped caller must be refused at B, and (unless
 * the row says otherwise) allowed at A by the same rule.
 */
const cases: {
  name: string;
  at: (loc: "a" | "b") => {
    method: Method;
    url: string;
    payload?: unknown;
    headers?: Record<string, string>;
  }; // prettier-ignore
}[] = [
  { name: "movements", at: (l) => post("/inventory/movements", movement(id(l))) },
  { name: "levels list", at: (l) => get(`/inventory/levels?locationId=${id(l)}`) },
  {
    name: "level",
    at: (l) => get(`/inventory/levels/one?variantId=${variantId}&locationId=${id(l)}`),
  },
  {
    name: "adjust",
    at: (l) =>
      post("/inventory/adjust", {
        variantId,
        locationId: id(l),
        qtyMilli: 100,
        reason: "adjustment",
      }),
  },
  { name: "cost", at: (l) => get(`/inventory/cost?variantId=${variantId}&locationId=${id(l)}`) },
  {
    name: "reorder point",
    at: (l) => ({
      method: "PUT",
      url: "/inventory/reorder-points",
      payload: {
        variantId,
        locationId: id(l),
        reorderPointMilli: 50_000,
        reorderQtyMilli: 1000,
      },
    }),
  },
  { name: "low stock", at: (l) => get(`/inventory/low-stock?locationId=${id(l)}`) },
  {
    name: "FEFO allocation",
    at: (l) =>
      get(`/inventory/batches/allocate?variantId=${variantId}&locationId=${id(l)}&qtyMilli=100`),
  },
  {
    name: "create serial",
    at: (l) => post("/inventory/serials", { variantId, serial: `NEW-${l}`, locationId: id(l) }),
  },
  { name: "get serial", at: (l) => get(`/inventory/serials/${serial[l]}`) },
  { name: "serial history", at: (l) => get(`/inventory/serial-history?serial=SN-${l}`) },
  { name: "warranty", at: (l) => get(`/inventory/warranty?serial=SN-${l}`) },
  {
    name: "serial status by id",
    at: (l) => post(`/inventory/serials/${serial[l]}/status`, { status: "in_stock" }),
  },
  {
    name: "move a serial",
    at: (l) =>
      post(`/inventory/serials/${serial.moving}/status`, { status: "in_stock", locationId: id(l) }),
  },
  {
    name: "resolve serial conflict",
    at: (l) => post(`/inventory/serial-conflicts/${conflict[l]}/resolve`, { resolution: "ok" }),
  },
  { name: "sell serial by id", at: (l) => post(`/inventory/serials/${serial[l]}/sell`, {}) },
  {
    name: "create price",
    at: (l) =>
      post("/pricing/prices", {
        variantId,
        locationId: id(l),
        unitPrice: 900,
        effectiveFrom: "2030-01-01T00:00:00.000Z",
      }),
  },
  {
    name: "update price",
    at: (l) => ({
      method: "PATCH",
      url: `/pricing/prices/${price[l]}`,
      payload: { unitPrice: 1100 },
    }),
  },
  { name: "archive price", at: (l) => post(`/pricing/prices/${price[l]}/archive`) },
  { name: "get location", at: (l) => get(`/tenancy/locations/${id(l)}`) },
  { name: "get terminal", at: (l) => get(`/tenancy/terminals/${term(l)}`) },
  {
    name: "create terminal",
    at: (l) =>
      post("/tenancy/terminals", {
        locationId: id(l),
        kind: "pwa",
        code: `NEW-${l}`,
        name: "New",
      }),
  },
  {
    name: "location settings",
    at: (l) => ({
      method: "PUT",
      url: "/settings/batches-expiry",
      payload: { scope: "location", scopeId: id(l), values: {} },
    }),
  },
  {
    name: "terminal settings",
    at: (l) => ({
      method: "PUT",
      url: "/settings/batches-expiry",
      payload: { scope: "terminal", scopeId: term(l), values: {} },
    }),
  },
  {
    name: "read terminal settings",
    at: (l) => ({ ...get("/settings/batches-expiry"), headers: { "x-terminal-id": term(l) } }),
  },
  {
    name: "invite",
    at: (l) =>
      post("/users/invite", {
        email: `new-${l}@example.test`,
        roleId: cashierRoleId,
        locationIds: [id(l)],
      }),
  },
];
const id = (l: "a" | "b") => (l === "a" ? locA : locB);
const term = (l: "a" | "b") => (l === "a" ? terminalA : terminalB);
const get = (url: string) => ({ method: "GET" as const, url });
const post = (url: string, payload: unknown = {}) => ({ method: "POST" as const, url, payload });

describe("each location-taking route", () => {
  it.each(cases)("$name: refused at B, allowed at A", async ({ at }) => {
    const { method, url, ...rest } = at("b");
    const denied = await req(method, url, { user: uAdminA, location: locA, ...rest });
    expect(denied.statusCode, denied.body).toBe(403);

    const ok = at("a");
    const allowed = await req(ok.method, ok.url, { ...ok, user: uAdminA, location: locA });
    expect(allowed.statusCode, allowed.body).toBeLessThan(300);

    // The owner's role covers every location, so the refused request works for them.
    const owner = await req(method, url, { user: uOwner, location: locA, ...rest });
    expect(owner.statusCode, owner.body).toBeLessThan(300);
  });

  it("an upper-case id is the same location", async () => {
    const url = (loc: string) => `/inventory/levels?locationId=${loc.toUpperCase()}`;
    const as = { user: uStockA, location: locA };
    expect((await req("GET", url(locA), as)).statusCode).toBe(200);
    expect((await req("GET", url(locB), as)).statusCode).toBe(403);
  });
});

describe("lists return only permitted locations", () => {
  const list = async (user: string, url: string) => {
    const res: Res = await req("GET", url, { user, location: locA });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const locs = (rows: { locationId: string | null }[]) => new Set(rows.map((r) => r.locationId));

  it.each([
    ["/inventory/levels", "levels"],
    ["/inventory/levels/negative", "items"],
    ["/inventory/low-stock", "items"],
    ["/tenancy/terminals", "terminals"],
  ])("%s", async (url, key) => {
    expect(locs((await list(uOwner, url))[key])).toEqual(new Set([locA, locB]));
    expect(locs((await list(uStockBoth, url))[key])).toEqual(new Set([locA, locB]));
    expect(locs((await list(uStockA, url))[key])).toEqual(new Set([locA]));
  });

  it("the level total counts only permitted rows", async () => {
    const mine = await list(uStockA, "/inventory/levels");
    expect(mine.total).toBe(mine.levels.length);
  });

  it("locations", async () => {
    const ids = async (user: string) =>
      (await list(user, "/tenancy/locations")).locations.map((l: { id: string }) => l.id).sort();
    expect(await ids(uOwner)).toEqual([locA, locB].sort());
    expect(await ids(uStockA)).toEqual([locA]);
  });

  it("serials and prices keep records that belong to no location", async () => {
    const serials = await list(uStockA, "/inventory/serials");
    expect(locs(serials.serials)).toEqual(new Set([locA, null]));
    expect(serials.total).toBe(serials.serials.length);
    const p = (await own("POST", "/catalog/products", { sku: "P3", name: "Cable" })).product.id;
    const v = (await own("GET", `/catalog/variants?productId=${p}`)).variants[0].id;
    for (const locationId of [locA, locB, null]) {
      await own("POST", "/pricing/prices", { variantId: v, locationId, unitPrice: 100 });
    }
    const prices = (await list(uStockA, `/pricing/prices?variantId=${v}`)).prices;
    expect(prices).toHaveLength(2);
    expect(locs(prices)).toEqual(new Set([locA, null]));
  });

  it("serial conflicts", async () => {
    const ids = async (user: string) =>
      (await list(user, "/inventory/serial-conflicts")).conflicts.map((c: { id: string }) => c.id);
    expect(await ids(uOwner)).toEqual(expect.arrayContaining([conflict.a, conflict.b]));
    expect(await ids(uStockA)).toEqual([conflict.a]);
  });

  it("recall trace and serial history", async () => {
    const recall = await list(uStockA, `/inventory/batches/${batchId}/recall`);
    expect(locs(recall.remaining)).toEqual(new Set([locA]));
    expect(locs(recall.sales)).toEqual(new Set([locA]));
    const history = await list(uStockA, "/inventory/serial-history?serial=SN-a");
    expect(locs(history.movements)).toEqual(new Set([locA]));
    expect(locs((await list(uOwner, "/inventory/serial-history?serial=SN-a")).movements)).toEqual(
      new Set([locA, locB]),
    );
  });

  it("level verification", async () => {
    await asTenant(sql, tenantId, async (tx) => {
      await tx`update stock_levels set qty_milli = qty_milli + 1 where variant_id = ${variantId}`;
    });
    expect(locs((await list(uOwner, "/inventory/levels/verify")).drift)).toEqual(
      new Set([locA, locB]),
    );
    expect(locs((await list(uStockA, "/inventory/levels/verify")).drift)).toEqual(new Set([locA]));
  });
});

describe("changes that reach every location need an all-locations role", () => {
  const cashier = (locationId: string | null) => ({
    roles: [{ roleId: cashierRoleId, locationId }],
  });

  it.each([
    ["default price", () => post("/pricing/prices", { variantId, unitPrice: 1 })],
    [
      "update the default price",
      () => ({
        method: "PATCH" as const,
        url: `/pricing/prices/${price.all}`,
        payload: { unitPrice: 1 },
      }),
    ],
    [
      "tenant settings",
      () => ({
        method: "PUT" as const,
        url: "/settings/batches-expiry",
        payload: { scope: "tenant", values: {} },
      }),
    ],
    [
      "new location",
      () => post("/tenancy/locations", { code: "N1", name: "New", receiptPrefix: "N1" }),
    ],
    [
      "invite to all locations",
      () => post("/users/invite", { email: "all@example.test", roleId: cashierRoleId }),
    ],
    [
      "give a role at all locations",
      () => ({ method: "PUT" as const, url: `/users/${uStockA}/roles`, payload: cashier(null) }),
    ],
    [
      "replace the roles of someone at B",
      () => ({ method: "PUT" as const, url: `/users/${uStaffB}/roles`, payload: cashier(locA) }),
    ],
  ])("%s", async (_name, build) => {
    const { method, url, payload } = build();
    const denied = await req(method, url, { user: uAdminA, location: locA, payload });
    expect(denied.statusCode, denied.body).toBe(403);
  });

  it("importing default prices", async () => {
    const csv = "Variant SKU,Unit price\nP1,5.00\n";
    const { job } = await own("POST", "/data/imports", {
      entity: "prices",
      format: "csv",
      contentBase64: Buffer.from(csv).toString("base64"),
      mapping: {
        entity: "prices",
        columns: { variantSku: "Variant SKU", unitPrice: "Unit price" },
      },
    });
    const url = `/data/imports/${job.id}/commit`;
    const denied = await req("POST", url, { user: uAdminA, location: locA, payload: {} });
    expect(denied.statusCode, denied.body).toBe(403);
  });
});

describe("default prices", () => {
  const manage = { url: "/pricing/prices", method: "POST" as const };

  it("capabilities say who may set them", async () => {
    const flag = async (user: string) =>
      (await req("GET", "/me/capabilities", { user, location: locA })).json().canSetDefaultPrices;
    expect(await flag(uOwner)).toBe(true);
    expect(await flag(uAdminA)).toBe(false);
    expect(await flag(uStockA)).toBe(false);
  });

  it("a role at the tenant's only location may set them without multi-location", async () => {
    const soloTenant = uuidv7();
    const uManager = uuidv7();
    await insertUser(sql, uManager);
    const solo = await seedDemoTenant(sql, {
      tenantId: soloTenant,
      name: "Solo",
      locations: [{ code: "MAIN", name: "Main", receiptPrefix: "MN" }],
      terminals: [],
      members: [{ userId: uManager, roleKeys: ["manager"], roleLocationCode: "MAIN" }],
    });
    await seedLicence(sql, soloTenant, seedLicenceDoc());
    const as = {
      user: uManager,
      location: solo.locationIdsByCode.MAIN as string,
      headers: { "x-tenant-id": soloTenant },
    };
    const caps = await req("GET", "/me/capabilities", as);
    expect(caps.json().canSetDefaultPrices).toBe(true);

    const product = await req("POST", "/catalog/products", {
      ...as,
      payload: { sku: "S1", name: "Solo" },
    });
    const productId = product.json().product.id;
    const variants = await req("GET", `/catalog/variants?productId=${productId}`, as);
    const payload = { variantId: variants.json().variants[0].id, unitPrice: 100 };
    const created = await req(manage.method, manage.url, { ...as, payload });
    expect(created.statusCode, created.body).toBe(201);
    const archived = await req("POST", `/pricing/prices/${created.json().price.id}/archive`, {
      ...as,
      payload: {},
    });
    expect(archived.statusCode, archived.body).toBe(200);

    // A second shop opens: the same role no longer covers every location.
    await asTenant(sql, soloTenant, async (tx) => {
      await tx`insert into locations (tenant_id, code, name, receipt_prefix)
               values (${soloTenant}, 'BR01', 'Branch', 'B1')`;
    });
    expect((await req(manage.method, manage.url, { ...as, payload })).statusCode).toBe(403);
  });
});

describe("editing a custom role", () => {
  const grant = (userId: string, roleKey: string, locationId: string | null) =>
    asTenant(sql, tenantId, async (tx) => {
      await tx`insert into role_assignments (tenant_id, user_id, role_id, location_id)
               select tenant_id, ${userId}, id, ${locationId} from roles where key = ${roleKey}`;
    });
  const newRole = async (key: string): Promise<string> =>
    (await own("POST", "/roles", { key, name: key, permissions: ["inventory.read"] })).id;
  const edit = (user: string, roleId: string, permissions: string[]) =>
    req("PUT", `/roles/${roleId}`, {
      user,
      location: locA,
      payload: { name: "Edited", permissions, maxLinePpm: 0, maxOrderPpm: 0 },
    });
  const permissionsOf = async (roleId: string): Promise<string[]> =>
    (await own("GET", "/roles")).roles.find((r: { id: string }) => r.id === roleId).permissions;
  const wider = ["inventory.manage", "inventory.read"];

  it("is refused to an admin at A when the role is also granted elsewhere", async () => {
    const atB = await newRole("role_at_b");
    await grant(uStaffB, "role_at_b", locB);
    const everywhere = await newRole("role_everywhere");
    await grant(uAdminA, "role_everywhere", null);
    const invited = await newRole("role_invited");
    await own("POST", "/users/invite", {
      email: "invited-b@example.test",
      roleId: invited,
      locationIds: [locB],
    });
    const invitedAll = await newRole("role_invited_all");
    await own("POST", "/users/invite", { email: "invited@example.test", roleId: invitedAll });

    for (const roleId of [atB, everywhere, invited, invitedAll]) {
      const denied = await edit(uAdminA, roleId, wider);
      expect(denied.statusCode, denied.body).toBe(403);
      // Taking permissions away reaches the other locations just the same.
      expect((await edit(uAdminA, roleId, [])).statusCode).toBe(403);
      expect(await permissionsOf(roleId)).toEqual(["inventory.read"]);
      expect((await edit(uOwner, roleId, wider)).statusCode).toBe(200);
    }
  });

  it("is allowed when the role is unused, or granted only at A", async () => {
    const roleId = await newRole("role_at_a");
    expect((await edit(uAdminA, roleId, wider)).statusCode).toBe(200);
    await grant(uStockA, "role_at_a", locA);
    const res = await edit(uAdminA, roleId, ["inventory.read"]);
    expect(res.statusCode, res.body).toBe(200);
  });

  it("a role at the tenant's only location covers all-location grants", async () => {
    const soloTenant = uuidv7();
    const uAdmin = uuidv7();
    await insertUser(sql, uAdmin);
    const solo = await seedDemoTenant(sql, {
      tenantId: soloTenant,
      name: "Solo",
      locations: [{ code: "MAIN", name: "Main", receiptPrefix: "MN" }],
      terminals: [],
      members: [{ userId: uAdmin, roleKeys: ["admin"], roleLocationCode: "MAIN" }],
    });
    await seedLicence(sql, soloTenant, seedLicenceDoc());
    const as = {
      user: uAdmin,
      location: solo.locationIdsByCode.MAIN as string,
      headers: { "x-tenant-id": soloTenant },
    };
    const body = {
      name: "Shared",
      permissions: ["inventory.manage", "inventory.read"],
      maxLinePpm: 50_000,
      maxOrderPpm: 50_000,
    };
    const created = await req("POST", "/roles", { ...as, payload: { key: "shared", ...body } });
    expect(created.statusCode, created.body).toBe(201);
    const roleId = created.json().id;
    await asTenant(sql, soloTenant, async (tx) => {
      await tx`insert into role_assignments (tenant_id, user_id, role_id)
               values (${soloTenant}, ${uAdmin}, ${roleId})`;
      await tx`insert into invitations
                 (tenant_id, email, role_id, invited_by, token_hash, expires_at)
               values (${soloTenant}, 'solo@example.test', ${roleId}, ${uAdmin}, 'h', now())`;
    });
    const save = (change: object = {}) =>
      req("PUT", `/roles/${roleId}`, { ...as, payload: { ...body, ...change } });
    const saved = await save({ name: "Renamed" });
    expect(saved.statusCode, saved.body).toBe(200);

    // Adding to the role would reach shops opened later, so that stays refused.
    for (const added of [
      { permissions: [...body.permissions, "roles.manage"] },
      { maxLinePpm: 60_000 },
      { maxOrderPpm: 60_000 },
    ]) {
      expect((await save(added)).statusCode, JSON.stringify(added)).toBe(403);
    }
    // Swapping one permission for another adds one too.
    expect((await save({ permissions: ["inventory.read", "roles.manage"] })).statusCode).toBe(403);
    const narrowed = { permissions: ["inventory.read"], maxLinePpm: 0, maxOrderPpm: 0 };
    expect((await save(narrowed)).statusCode).toBe(200);

    // A second shop opens: the grant now reaches further than the admin does.
    await asTenant(sql, soloTenant, async (tx) => {
      await tx`insert into locations (tenant_id, code, name, receipt_prefix)
               values (${soloTenant}, 'BR01', 'Branch', 'B1')`;
    });
    expect((await save(narrowed)).statusCode).toBe(403);
  });

  it("needs each permission wherever the role is granted, not only roles.manage", async () => {
    await own("POST", "/roles", {
      key: "role_editor",
      name: "Role editor",
      permissions: ["roles.manage"],
    });
    await grant(uRoleEditor, "role_editor", null);
    const roleId = await newRole("role_at_b_only");
    await grant(uStaffB, "role_at_b_only", locB);
    expect((await edit(uRoleEditor, roleId, wider)).statusCode).toBe(403);
    expect((await edit(uRoleEditor, roleId, [])).statusCode).toBe(200);
  });
});

describe("the limit is per permission", () => {
  it("a wider role does not widen a narrower one", async () => {
    const as = { user: uMixed, location: locA };
    // Cashier everywhere: may see both locations. Stock keeper at A: only A's stock.
    const locations = await req("GET", "/tenancy/locations", as);
    expect(locations.json().locations).toHaveLength(2);
    expect((await req("GET", `/inventory/levels?locationId=${locA}`, as)).statusCode).toBe(200);
    expect((await req("GET", `/inventory/levels?locationId=${locB}`, as)).statusCode).toBe(403);
  });
});
