import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";

/**
 * T16 performance acceptance: import 100k products + 300k barcodes in ≤ 10 min
 * with a validation report. The full scale runs when RUN_IMPORT_PERF=1 (the
 * number the acceptance criterion names); by default the test runs a smaller
 * synthetic set so the normal integration suite stays fast, while still
 * exercising the decode → validate → batched-upsert path end to end.
 */

const FULL = process.env.RUN_IMPORT_PERF === "1";
const PRODUCTS = FULL ? 100_000 : 2_000;
const BARCODES = FULL ? 300_000 : 6_000;
const BUDGET_MS = 10 * 60 * 1000;

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;
const tenant = uuidv7();
const user = uuidv7();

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
    licencePublicKey: "unused",
  };
}

function req(method: "GET" | "POST", url: string, payload?: unknown) {
  const headers: Record<string, string> = { "x-tenant-id": tenant, "x-user-id": user };
  if (payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

async function importCsv(
  entity: string,
  columns: Record<string, string>,
  csv: string,
): Promise<{ job: unknown; ms: number }> {
  const started = Date.now();
  const up = await req("POST", "/data/imports", {
    entity,
    format: "csv",
    filename: `${entity}.csv`,
    mapping: { entity, columns },
    contentBase64: Buffer.from(csv, "utf8").toString("base64"),
  });
  expect(up.statusCode).toBe(201);
  const id = up.json().job.id;
  const commit = await req("POST", `/data/imports/${id}/commit`);
  expect(commit.statusCode).toBe(200);
  for (;;) {
    const got = await req("GET", `/data/imports/${id}`);
    const job = got.json().job;
    if (job.status === "committed" || job.status === "failed") {
      return { job, ms: Date.now() - started };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  await appSql`INSERT INTO "user" (id, name, email, email_verified) VALUES (${user}, 'u', ${`${user}@x.test`}, true)`;
  await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Perf Shop",
    members: [{ userId: user, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("import performance", () => {
  it(
    `imports ${PRODUCTS} products + ${BARCODES} barcodes within the time budget`,
    async () => {
      const productLines = ["SKU,Name"];
      for (let i = 0; i < PRODUCTS; i++) productLines.push(`PX-${i},Product ${i}`);
      const prod = await importCsv(
        "products",
        { sku: "SKU", name: "Name" },
        `${productLines.join("\n")}\n`,
      );
      const pj = prod.job as { status: string; okRows: number };
      expect(pj.status).toBe("committed");
      expect(pj.okRows).toBe(PRODUCTS);

      // Barcodes: a few per product, referencing each product's default variant.
      const barcodeLines = ["Barcode,Variant SKU"];
      let code = 1_000_000_000_000;
      for (let i = 0; i < PRODUCTS && barcodeLines.length <= BARCODES; i++) {
        const per = Math.ceil(BARCODES / PRODUCTS);
        for (let k = 0; k < per && barcodeLines.length <= BARCODES; k++) {
          barcodeLines.push(`${code++},PX-${i}`);
        }
      }
      const bc = await importCsv(
        "barcodes",
        { code: "Barcode", variantSku: "Variant SKU" },
        `${barcodeLines.join("\n")}\n`,
      );
      const bj = bc.job as { status: string; okRows: number };
      expect(bj.status).toBe("committed");
      expect(bj.okRows).toBe(barcodeLines.length - 1);

      const total = prod.ms + bc.ms;
      // eslint-disable-next-line no-console
      console.log(
        `import perf: ${PRODUCTS} products in ${prod.ms}ms, ${bj.okRows} barcodes in ${bc.ms}ms (total ${total}ms)`,
      );
      expect(total).toBeLessThan(BUDGET_MS);
    },
    BUDGET_MS + 120_000,
  );
});
