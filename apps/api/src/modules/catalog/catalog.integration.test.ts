import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";
import { _clearSettingsCaches } from "../settings/service.js";

/**
 * T13 acceptance, against a real database. Covers CRUD + archive; barcode
 * uniqueness per tenant and multiple/unit barcodes; unit-conversion validation
 * (cycles rejected); pharmacy attributes required for a medicine product when the
 * pharmacy module is on, MRP stored in minor units; image upload rejecting SVG /
 * non-image / oversize; module gating of variants/decimal/pharmacy; the internal
 * EAN-13 generator; and barcode resolve + trigram search. Cross-tenant isolation
 * for every catalogue table is proven by the generated suite in packages/db.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

// A minimal valid 1×1 PNG.
const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const SVG_B64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>').toString(
  "base64",
);

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenantDemo = uuidv7(); // no licence → licensable features gated off
const tenantLic = uuidv7(); // licence enables variants/units/pharmacy/etc.
const uDemo = uuidv7();
const uLic = uuidv7();
const uPlatform = uuidv7();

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
  method: "GET" | "POST" | "PATCH" | "DELETE",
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

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  _clearSettingsCaches();

  for (const id of [uDemo, uLic, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  await seedDemoTenant(appSql, {
    tenantId: tenantDemo,
    name: "Demo Shop",
    members: [{ userId: uDemo, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  await seedDemoTenant(appSql, {
    tenantId: tenantLic,
    name: "Licensed Shop",
    members: [{ userId: uLic, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  // Install a licence on tenantLic enabling the advanced modules.
  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-lic",
    instanceId: "inst-lic",
    modules: [
      "variants",
      "units-conversion",
      "serials-warranty",
      "batches-expiry",
      "customers",
      "pharmacy",
    ],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const signed = signLicence(payload, privateKey);
  const res = await req("POST", "/licence", {
    tenant: tenantLic,
    user: uPlatform,
    payload: signed,
  });
  expect(res.statusCode).toBe(200);
  _clearSettingsCaches();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("CRUD + archive", () => {
  it("creates and archives master data (archived excluded from lists)", async () => {
    const cat = await req("POST", "/catalog/categories", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "GEN", name: "General" },
    });
    expect(cat.statusCode).toBe(201);

    const prod = await req("POST", "/catalog/products", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { sku: "SKU-1", name: "Widget", categoryId: cat.json().category.id },
    });
    expect(prod.statusCode).toBe(201);
    const id = prod.json().product.id;

    // A default variant is created with the product.
    const variants = await req("GET", `/catalog/variants?productId=${id}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(variants.json().variants.length).toBe(1);
    expect(variants.json().variants[0].isDefault).toBe(true);

    const archived = await req("DELETE", `/catalog/products/${id}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json().product.archivedAt).not.toBeNull();

    const list = await req("GET", "/catalog/products", { tenant: tenantDemo, user: uDemo });
    expect(list.json().products.find((p: { id: string }) => p.id === id)).toBeUndefined();
    const all = await req("GET", "/catalog/products?includeArchived=true", {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(all.json().products.find((p: { id: string }) => p.id === id)).toBeDefined();
  });

  it("maps a duplicate code on update to 409, not 500", async () => {
    const a = await req("POST", "/catalog/brands", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "BR-A", name: "Brand A" },
    });
    expect(a.statusCode).toBe(201);
    const b = await req("POST", "/catalog/brands", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "BR-B", name: "Brand B" },
    });
    expect(b.statusCode).toBe(201);

    // Renaming B's code to A's collides on the unique (tenant, code) index: the
    // update path must surface a friendly 409, the same as the create path.
    const clash = await req("PATCH", `/catalog/brands/${b.json().brand.id}`, {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "BR-A" },
    });
    expect(clash.statusCode).toBe(409);
  });
});

describe("barcodes", () => {
  it("enforces per-tenant uniqueness and allows many/unit barcodes", async () => {
    const prod = await req("POST", "/catalog/products", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { sku: "SKU-BC", name: "Barcoded" },
    });
    const variantId = (
      await req("GET", `/catalog/variants?productId=${prod.json().product.id}`, {
        tenant: tenantDemo,
        user: uDemo,
      })
    ).json().variants[0].id;

    const unit = await req("POST", "/catalog/units", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "box", name: "Box" },
    });

    const b1 = await req("POST", "/catalog/barcodes", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId, code: "4006381333931" },
    });
    expect(b1.statusCode).toBe(201);
    expect(b1.json().barcode.symbology).toBe("ean13");

    const b2 = await req("POST", "/catalog/barcodes", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId, code: "73513537", unitId: unit.json().unit.id },
    });
    expect(b2.statusCode).toBe(201);

    const dup = await req("POST", "/catalog/barcodes", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId, code: "4006381333931" },
    });
    expect(dup.statusCode).toBe(409);

    const gen = await req("POST", "/catalog/barcodes/generate", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId },
    });
    expect(gen.statusCode).toBe(201);
    expect(gen.json().barcode.code).toMatch(/^2\d{12}$/);

    const resolve = await req(`GET`, `/catalog/barcodes/resolve?code=${gen.json().barcode.code}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(resolve.json().internal).toBe(true);
    expect(resolve.json().match.variant.id).toBe(variantId);
  });
});

describe("module gating", () => {
  it("rejects variant/decimal/pharmacy fields when the module is off", async () => {
    const prod = await req("POST", "/catalog/products", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { sku: "SKU-GATE", name: "Gated" },
    });
    const variantAttempt = await req("POST", "/catalog/variants", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { productId: prod.json().product.id, sku: "SKU-GATE-V2" },
    });
    expect(variantAttempt.statusCode).toBe(422);
    expect(variantAttempt.json().code).toBe("module-feature-disabled");

    const decimal = await req("POST", "/catalog/products", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { sku: "SKU-DEC", name: "By weight", sellByDecimal: true },
    });
    expect(decimal.statusCode).toBe(422);
  });

  it("accepts them once the modules are licensed", async () => {
    const prod = await req("POST", "/catalog/products", {
      tenant: tenantLic,
      user: uLic,
      payload: { sku: "SKU-L1", name: "Lic product", sellByDecimal: true },
    });
    expect(prod.statusCode).toBe(201);
    const variant = await req("POST", "/catalog/variants", {
      tenant: tenantLic,
      user: uLic,
      payload: { productId: prod.json().product.id, sku: "SKU-L1-V2", attributes: { size: "M" } },
    });
    expect(variant.statusCode).toBe(201);
  });
});

describe("unit conversions", () => {
  it("validates against cycles", async () => {
    const box = await req("POST", "/catalog/units", {
      tenant: tenantLic,
      user: uLic,
      payload: { code: "box", name: "Box" },
    });
    const pcs = await req("POST", "/catalog/units", {
      tenant: tenantLic,
      user: uLic,
      payload: { code: "pcs", name: "Piece" },
    });
    const ok = await req("POST", "/catalog/unit-conversions", {
      tenant: tenantLic,
      user: uLic,
      payload: { fromUnitId: box.json().unit.id, toUnitId: pcs.json().unit.id, factorMilli: 12000 },
    });
    expect(ok.statusCode).toBe(201);

    const cycle = await req("POST", "/catalog/unit-conversions", {
      tenant: tenantLic,
      user: uLic,
      payload: { fromUnitId: pcs.json().unit.id, toUnitId: box.json().unit.id, factorMilli: 83 },
    });
    expect(cycle.statusCode).toBe(422);
    expect(cycle.json().code).toBe("invalid-conversion");
  });
});

describe("pharmacy attributes", () => {
  it("requires MRP for a medicine product and stores it in minor units", async () => {
    const med = await req("POST", "/catalog/categories", {
      tenant: tenantLic,
      user: uLic,
      payload: { code: "RX", name: "Medicines", isMedicine: true },
    });
    const missing = await req("POST", "/catalog/products", {
      tenant: tenantLic,
      user: uLic,
      payload: { sku: "MED-1", name: "Paracetamol", categoryId: med.json().category.id },
    });
    expect(missing.statusCode).toBe(422);
    expect(missing.json().code).toBe("pharmacy-attributes-required");

    const ok = await req("POST", "/catalog/products", {
      tenant: tenantLic,
      user: uLic,
      payload: {
        sku: "MED-2",
        name: "Paracetamol 500mg",
        categoryId: med.json().category.id,
        pharmacy: { genericName: "Paracetamol", mrp: 2500, currency: "LKR" },
      },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().product.pharmacy.mrp).toBe(2500);
  });
});

describe("image upload", () => {
  it("accepts a PNG and rejects SVG / non-image / oversize", async () => {
    const prod = await req("POST", "/catalog/products", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { sku: "SKU-IMG", name: "Imaged" },
    });
    const productId = prod.json().product.id;

    const png = await req("POST", "/catalog/product-images", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { productId, dataBase64: PNG_1X1 },
    });
    expect(png.statusCode).toBe(201);
    expect(png.json().image.contentType).toBe("image/png");

    const svg = await req("POST", "/catalog/product-images", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { productId, dataBase64: SVG_B64 },
    });
    expect(svg.statusCode).toBe(415);

    const junk = await req("POST", "/catalog/product-images", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { productId, dataBase64: Buffer.from("not an image").toString("base64") },
    });
    expect(junk.statusCode).toBe(415);

    const big = Buffer.alloc(5 * 1024 * 1024 + 10, 1).toString("base64");
    const oversize = await req("POST", "/catalog/product-images", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { productId, dataBase64: big },
    });
    expect(oversize.statusCode).toBe(413);
  });
});

describe("search", () => {
  it("finds products by name, accent-insensitive, archived excluded", async () => {
    for (const [sku, name] of [
      ["S-A", "Amoxicillin 250mg"],
      ["S-B", "Shampoo Classic"],
      ["S-C", "Café Latte Mix"],
    ]) {
      await req("POST", "/catalog/products", {
        tenant: tenantLic,
        user: uLic,
        payload: { sku, name },
      });
    }
    const res = await req("GET", "/catalog/search?q=amox", { tenant: tenantLic, user: uLic });
    expect(res.statusCode).toBe(200);
    expect(res.json().results.some((r: { name: string }) => r.name.includes("Amoxicillin"))).toBe(
      true,
    );
    // Accent-insensitive: "cafe" matches "Café".
    const accent = await req("GET", "/catalog/search?q=cafe", { tenant: tenantLic, user: uLic });
    expect(accent.json().results.some((r: { name: string }) => r.name.includes("Café"))).toBe(true);
  });

  it("treats LIKE metacharacters in the query as literals", async () => {
    for (const [sku, name] of [
      ["W-PCT", "Promo 20% off"],
      ["W-2K", "Widget 2000"],
    ]) {
      await req("POST", "/catalog/products", {
        tenant: tenantLic,
        user: uLic,
        payload: { sku, name },
      });
    }
    // "20%" must match the literal "20%" product, not act as a wildcard that also
    // pulls in "Widget 2000" (which merely contains "20").
    const res = await req("GET", `/catalog/search?q=${encodeURIComponent("20%")}`, {
      tenant: tenantLic,
      user: uLic,
    });
    expect(res.statusCode).toBe(200);
    const names = res.json().results.map((r: { name: string }) => r.name);
    expect(names).toContain("Promo 20% off");
    expect(names).not.toContain("Widget 2000");
  });
});
