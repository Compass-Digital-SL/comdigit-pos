import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { TenantDatabase } from "../../db.js";
import type { RouteContext } from "../../registry/define-route.js";
import { headerIdentity } from "../../test-support.js";
import { _clearSettingsCaches } from "../settings/service.js";
import { queueSerialConflict } from "./serials.js";
import { recordMovements, verifyStockLevels } from "./service.js";

/**
 * T17 acceptance, against a real database. Covers: the app role cannot mutate
 * movements and levels equal the ledger sum over random sequences; 50 concurrent
 * sales of one variant lose no update; weighted-average cost matches a
 * hand-calculated fixture; a serial cannot be sold twice online and an offline
 * double-sale queues a conflict; warranty lookup returns the sale/customer/end;
 * and the single-location level query uses its unique index (EXPLAIN). Cross-
 * tenant isolation for every inventory table is proven by the generated suite in
 * packages/db.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;
let tdb: TenantDatabase;

const tenantDemo = uuidv7(); // no licence → serials-warranty gated off
const tenantLic = uuidv7(); // licence enables serials-warranty etc.
const uDemo = uuidv7();
const uLic = uuidv7();
const uPlatform = uuidv7();
let mainDemo = "";

function configFor(databaseUrl: string): AppConfig {
  return {
    nodeEnv: "test",
    isProduction: false,
    roles: ["api"],
    runsApi: true,
    runsWorker: false,
    host: "127.0.0.1",
    port: 0,
    logLevel: "silent",
    databaseUrl,
    pgbossDatabaseUrl: databaseUrl,
    corsOrigins: [],
    cookieSecret: "test-cookie-secret-abcdef",
    bodyLimit: 16_777_216,
    auth: {
      appName: "COMDIGIT POS",
      secret: "test-auth-secret-abcdef-123456",
      baseURL: "http://localhost:3000",
      basePath: "/api/auth",
      trustedOrigins: ["http://localhost:3000"],
      require2fa: false,
      totpIssuer: "COMDIGIT POS",
      breachedPasswordCheck: false,
      minPasswordLength: 10,
      sessionIdleTimeoutSeconds: 28_800,
      sessionAbsoluteTimeoutSeconds: 43_200,
      sessionRefreshSeconds: 3_600,
    },
    email: {
      provider: "capture",
      from: "no-reply@comdigit.test",
      smtpHost: "localhost",
      smtpPort: 1025,
      smtpSecure: false,
    },
    tenant: { tenantId: undefined, multiTenant: true },
    licencePublicKey: pubRaw,
  };
}

async function insertUser(sql: Sql, id: string): Promise<void> {
  await sql`
    INSERT INTO "user" (id, name, email, email_verified)
    VALUES (${id}, ${`u-${id}`}, ${`${id}@example.test`}, true)
  `;
}

function req(
  method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
  url: string,
  opts: { tenant: string; user?: string; payload?: unknown },
) {
  const headers: Record<string, string> = { "x-tenant-id": opts.tenant };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

/** A product + its default variant id for a tenant (catalogue API). */
async function makeVariant(
  tenant: string,
  user: string,
  body: Record<string, unknown>,
): Promise<string> {
  const prod = await req("POST", "/catalog/products", { tenant, user, payload: body });
  expect(prod.statusCode).toBe(201);
  const variants = await req("GET", `/catalog/variants?productId=${prod.json().product.id}`, {
    tenant,
    user,
  });
  return variants.json().variants[0].id as string;
}

/** Run a direct tenant transaction and hand the service a minimal RouteContext. */
async function withTenant<T>(tenant: string, fn: (ctx: RouteContext) => Promise<T>): Promise<T> {
  return tdb.runInTenantTx({ tenantId: tenant }, (tx) =>
    fn({ tx, tenantId: tenant } as unknown as RouteContext),
  );
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  tdb = new TenantDatabase(customer.creds.roles.app.url);
  _clearSettingsCaches();

  for (const id of [uDemo, uLic, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  const demo = await seedDemoTenant(appSql, {
    tenantId: tenantDemo,
    name: "Demo Shop",
    members: [{ userId: uDemo, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  await seedDemoTenant(appSql, {
    tenantId: tenantLic,
    name: "Licensed Shop",
    members: [{ userId: uLic, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  mainDemo = demo.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-lic",
    instanceId: "inst-lic",
    modules: ["serials-warranty"],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const res = await req("POST", "/licence", {
    tenant: tenantLic,
    user: uPlatform,
    payload: signLicence(payload, privateKey),
  });
  expect(res.statusCode).toBe(200);
  _clearSettingsCaches();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await tdb?.close();
  await customer?.cleanup();
});

describe("ledger invariant: levels equal the ledger sum", () => {
  it("holds over random movement sequences and movements cannot be mutated", async () => {
    const variant = await makeVariant(tenantDemo, uDemo, { sku: "LEDGER-1", name: "Ledger item" });

    // Apply several random sequences of signed movements; the level must always
    // equal the sum of the ledger for that variant × location.
    let expected = 0;
    for (let seq = 0; seq < 5; seq++) {
      const deltas = Array.from({ length: 12 }, () => (Math.floor(Math.random() * 21) - 10) * 1000);
      await withTenant(tenantDemo, (ctx) =>
        recordMovements(
          ctx,
          deltas.map((qtyMilli) => ({
            variantId: variant,
            locationId: mainDemo,
            qtyMilli,
            reason: "adjustment" as const,
          })),
        ),
      );
      expected += deltas.reduce((a, b) => a + b, 0);
    }

    const verify = await withTenant(tenantDemo, (ctx) => verifyStockLevels(ctx.tx));
    expect(verify.ok).toBe(true);

    const level = await req(
      "GET",
      `/inventory/levels/one?variantId=${variant}&locationId=${mainDemo}`,
      { tenant: tenantDemo, user: uDemo },
    );
    expect(level.json().level.qtyMilli).toBe(expected);

    // The app role has INSERT + SELECT only on the ledger (append-only grant):
    // UPDATE and DELETE are revoked and raise a privilege error.
    await expect(
      appSql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
        await tx`update stock_movements set qty_milli = 0 where tenant_id = ${tenantDemo}`;
      }),
    ).rejects.toThrow();
    await expect(
      appSql.begin(async (tx) => {
        await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
        await tx`delete from stock_movements where tenant_id = ${tenantDemo}`;
      }),
    ).rejects.toThrow();
  });
});

describe("concurrency: no lost updates", () => {
  it("50 parallel sales of one variant leave the exact level", async () => {
    const variant = await makeVariant(tenantDemo, uDemo, {
      sku: "CONC-1",
      name: "Concurrent item",
    });
    // Open with 100 units.
    await withTenant(tenantDemo, (ctx) =>
      recordMovements(ctx, [
        { variantId: variant, locationId: mainDemo, qtyMilli: 100_000, reason: "opening" },
      ]),
    );

    // 50 concurrent sales of 1 unit each, each in its own transaction.
    await Promise.all(
      Array.from({ length: 50 }, () =>
        withTenant(tenantDemo, (ctx) =>
          recordMovements(ctx, [
            { variantId: variant, locationId: mainDemo, qtyMilli: -1_000, reason: "sale" },
          ]),
        ),
      ),
    );

    const level = await req(
      "GET",
      `/inventory/levels/one?variantId=${variant}&locationId=${mainDemo}`,
      { tenant: tenantDemo, user: uDemo },
    );
    expect(level.json().level.qtyMilli).toBe(50_000);

    const count = (await appSql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
      return tx`select count(*)::int as n from stock_movements where variant_id = ${variant}`;
    })) as unknown as { n: number }[];
    expect(count[0]?.n).toBe(51);
  });
});

describe("weighted-average cost", () => {
  it("matches a hand-calculated fixture and snapshots cost on a sale", async () => {
    const variant = await makeVariant(tenantDemo, uDemo, { sku: "COST-1", name: "Cost item" });
    // 10 @ 100, then 10 @ 200 → average 150.
    await withTenant(tenantDemo, (ctx) =>
      recordMovements(ctx, [
        {
          variantId: variant,
          locationId: mainDemo,
          qtyMilli: 10_000,
          reason: "opening",
          unitCostMinor: 100,
        },
      ]),
    );
    await withTenant(tenantDemo, (ctx) =>
      recordMovements(ctx, [
        {
          variantId: variant,
          locationId: mainDemo,
          qtyMilli: 10_000,
          reason: "grn",
          unitCostMinor: 200,
        },
      ]),
    );
    const cost = await req("GET", `/inventory/cost?variantId=${variant}&locationId=${mainDemo}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(cost.json().cost.avgCostMinor).toBe(150);

    // A sale snapshots the current average as its movement cost.
    const sale = await withTenant(tenantDemo, (ctx) =>
      recordMovements(ctx, [
        { variantId: variant, locationId: mainDemo, qtyMilli: -1_000, reason: "sale" },
      ]),
    );
    const movementId = sale[0]?.movementId as string;
    const snap = (await appSql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
      return tx`select unit_cost_minor from stock_movements where id = ${movementId}`;
    })) as unknown as { unit_cost_minor: string }[];
    expect(Number(snap[0]?.unit_cost_minor)).toBe(150);
  });
});

describe("serials, warranty and conflicts", () => {
  it("gates serials behind the serials-warranty module", async () => {
    const variant = await makeVariant(tenantDemo, uDemo, { sku: "SER-OFF", name: "No serials" });
    const res = await req("POST", "/inventory/serials", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId: variant, serial: "SN-1" },
    });
    expect(res.statusCode).toBe(422);
  });

  it("validates IMEI (Luhn), cannot sell a serial twice, and queues an offline double-sale", async () => {
    const variant = await makeVariant(tenantLic, uLic, {
      sku: "IMEI-1",
      name: "Phone",
      trackSerial: true,
    });

    // Invalid IMEI rejected; valid IMEI accepted.
    const bad = await req("POST", "/inventory/serials", {
      tenant: tenantLic,
      user: uLic,
      payload: { variantId: variant, serial: "490154203237519", serialType: "imei" },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await req("POST", "/inventory/serials", {
      tenant: tenantLic,
      user: uLic,
      payload: { variantId: variant, serial: "490154203237518", serialType: "imei" },
    });
    expect(ok.statusCode).toBe(201);
    const serialId = ok.json().serial.id as string;

    const sell1 = await req("POST", `/inventory/serials/${serialId}/sell`, {
      tenant: tenantLic,
      user: uLic,
      payload: { saleId: uuidv7() },
    });
    expect(sell1.statusCode).toBe(200);
    const sell2 = await req("POST", `/inventory/serials/${serialId}/sell`, {
      tenant: tenantLic,
      user: uLic,
      payload: { saleId: uuidv7() },
    });
    expect(sell2.statusCode).toBe(409);

    // Simulate an offline double-sale on another terminal (sync C5): both sales
    // stand and a conflict is queued for the manager.
    await withTenant(tenantLic, (ctx) =>
      queueSerialConflict(ctx, {
        serial: "490154203237518",
        reason: "double_sale",
        details: { terminals: ["T1", "T2"] },
      }),
    );
    const open = await req("GET", "/inventory/serial-conflicts?status=open", {
      tenant: tenantLic,
      user: uLic,
    });
    expect(open.json().conflicts.length).toBeGreaterThanOrEqual(1);
    const conflictId = open.json().conflicts[0].id as string;

    const resolved = await req("POST", `/inventory/serial-conflicts/${conflictId}/resolve`, {
      tenant: tenantLic,
      user: uLic,
      payload: { resolution: "Reversed the second sale." },
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json().conflict.status).toBe("resolved");
  });

  it("warranty lookup returns the sale, customer and warranty end date", async () => {
    const variant = await makeVariant(tenantLic, uLic, {
      sku: "WAR-1",
      name: "Warranted device",
      trackSerial: true,
      warrantyMonths: 12,
      warrantyType: "manufacturer",
    });
    const created = await req("POST", "/inventory/serials", {
      tenant: tenantLic,
      user: uLic,
      payload: { variantId: variant, serial: "WARSN-001" },
    });
    expect(created.statusCode).toBe(201);
    const serialId = created.json().serial.id as string;

    const customerId = uuidv7();
    const saleId = uuidv7();
    const sold = await req("POST", `/inventory/serials/${serialId}/sell`, {
      tenant: tenantLic,
      user: uLic,
      payload: {
        saleId,
        customerId,
        customerName: "Nimal Perera",
        warrantyStart: "2026-01-01",
      },
    });
    expect(sold.statusCode).toBe(200);
    // Warranty end derived from the product's 12 months.
    expect(sold.json().serial.warrantyEnd).toBe("2027-01-01");

    const lookup = await req("GET", "/inventory/warranty?serial=WARSN-001", {
      tenant: tenantLic,
      user: uLic,
    });
    expect(lookup.statusCode).toBe(200);
    const body = lookup.json();
    expect(body.saleId).toBe(saleId);
    expect(body.customerId).toBe(customerId);
    expect(body.customerName).toBe("Nimal Perera");
    expect(body.warrantyEnd).toBe("2027-01-01");
    expect(body.inWarranty).toBe(true);
  });
});

describe("low stock & performance", () => {
  it("lists variants at or below their reorder point", async () => {
    const variant = await makeVariant(tenantDemo, uDemo, { sku: "LOW-1", name: "Low item" });
    await withTenant(tenantDemo, (ctx) =>
      recordMovements(ctx, [
        { variantId: variant, locationId: mainDemo, qtyMilli: 3_000, reason: "opening" },
      ]),
    );
    await req("PUT", "/inventory/reorder-points", {
      tenant: tenantDemo,
      user: uDemo,
      payload: {
        variantId: variant,
        locationId: mainDemo,
        reorderPointMilli: 5_000,
        reorderQtyMilli: 20_000,
      },
    });
    const low = await req(`GET`, `/inventory/low-stock?locationId=${mainDemo}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(
      low.json().items.find((i: { variantId: string }) => i.variantId === variant),
    ).toBeDefined();
  });

  it("uses the unique index for the single-location level query (EXPLAIN)", async () => {
    // Seed a realistic set (products → variants → levels) so the planner has a
    // reason to choose the index; a point lookup on (tenant_id, variant_id,
    // location_id) must be an Index Scan, never a Seq Scan (acceptance: ≤ 20 ms
    // p95 at 100k variants — the plan shape is what makes that hold at scale).
    const variant = await appSql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
      await tx`
        insert into products (tenant_id, sku, name)
        select ${tenantDemo}, 'PF-' || g, 'Perf ' || g from generate_series(1, 3000) g
      `;
      await tx`
        insert into variants (tenant_id, product_id, sku, is_default)
        select tenant_id, id, sku || '-V', true from products where sku like 'PF-%'
      `;
      await tx`
        insert into stock_levels (tenant_id, variant_id, location_id, qty_milli)
        select tenant_id, id, ${mainDemo}, 10 from variants where sku like 'PF-%-V'
      `;
      await tx`analyze stock_levels`;
      const rows = (await tx`
        select id from variants where sku = 'PF-1500-V'
      `) as unknown as { id: string }[];
      return rows[0]?.id as string;
    });

    const plan = (await appSql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantDemo}, true)`;
      return tx`
        explain (format json)
        select qty_milli from stock_levels
        where variant_id = ${variant} and location_id = ${mainDemo}
      `;
    })) as unknown as unknown[];
    const planJson = JSON.stringify(plan);
    expect(planJson).toContain("Index");
    expect(planJson).not.toContain("Seq Scan");
  });
});
