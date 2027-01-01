import { generateKeyPairSync } from "node:crypto";
import type { SaleCompletePayload } from "@comdigit/contracts";
import { type Cart, cartTotals, money } from "@comdigit/core";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { TenantDatabase } from "../../db.js";
import type { RouteContext } from "../../registry/define-route.js";
import { headerIdentity, insertUser, testConfig } from "../../test-support.js";
import { recordMovements } from "../inventory/service.js";

/**
 * T23 acceptance, against a real database (sync-protocol §5 / §8 rows C2, C3, C8
 * and server-side receipt-gap detection). A `sale.complete` command is driven end
 * to end through the live `/sync/v1/push` endpoint — the same path a terminal uses
 * — so the handler runs against the real registry, RLS and append-only ledgers.
 * Covers: a matching sale ingests once and is idempotent on replay (C2); a total
 * disagreement is flagged, never rewritten (§1.4); a look-alike second sale is
 * flagged possible_duplicate (C3); a credit sale over the available limit is
 * flagged (C8); a receipt-sequence jump is flagged and surfaced by the read API;
 * and the back-office read models return the sale, its lines and its tenders.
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

const tenantId = uuidv7();
const owner = uuidv7();
const platformUser = uuidv7();
let locationId = "";

function req(
  method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
  url: string,
  opts: { user?: string; token?: string; payload?: unknown },
) {
  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

async function withTenant<T>(fn: (ctx: RouteContext) => Promise<T>): Promise<T> {
  return tdb.runInTenantTx({ tenantId }, (tx) => fn({ tx, tenantId } as unknown as RouteContext));
}

async function makeVariant(sku: string, name: string): Promise<string> {
  const prod = await req("POST", "/catalog/products", { user: owner, payload: { sku, name } });
  expect(prod.statusCode).toBe(201);
  const variants = await req("GET", `/catalog/variants?productId=${prod.json().product.id}`, {
    user: owner,
  });
  return variants.json().variants[0].id as string;
}

async function stock(variantId: string, qtyMilli: number): Promise<void> {
  await withTenant((ctx) =>
    recordMovements(ctx, [
      { variantId, locationId, qtyMilli, reason: "opening", unitCostMinor: 100 },
    ]),
  );
}

async function makeTerminal(code: string): Promise<string> {
  const res = await req("POST", "/tenancy/terminals", {
    user: owner,
    payload: { locationId, kind: "desktop", code, name: `Till ${code}` },
  });
  expect(res.statusCode).toBe(201);
  return res.json().terminal.id as string;
}

async function enrol(terminalId: string): Promise<string> {
  const pairing = await req("POST", `/sync/devices/${terminalId}/pairing-code`, { user: owner });
  expect(pairing.statusCode).toBe(201);
  const res = await req("POST", "/sync/v1/enrol", {
    payload: {
      pairingCode: pairing.json().code,
      publicKey: "dGVzdC1rZXk=",
      deviceName: "Test",
      protocol: 1,
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json().credentials.accessToken as string;
}

/**
 * Build a cash sale of one variant, pricing it with the shared engine so the
 * declared totals match the server recompute (no spurious mismatch). Overrides let
 * a test provoke a specific flag.
 */
function buildSale(opts: {
  terminalId: string;
  variantId: string;
  saleId?: string;
  receiptSeq: number;
  qtyMilli?: number;
  unitPriceMinor?: number;
  tenders?: SaleCompletePayload["tenders"];
  availableCreditMinor?: number;
  customerId?: string;
  overrideTotals?: Partial<SaleCompletePayload["totals"]>;
  occurredAt?: string;
}): SaleCompletePayload {
  const qtyMilli = opts.qtyMilli ?? 1000;
  const unitPriceMinor = opts.unitPriceMinor ?? 50_000;
  const currency = "LKR";
  const cart: Cart = {
    currency,
    lines: [
      {
        unitPrice: money(unitPriceMinor, currency),
        qty: { milli: BigInt(qtyMilli) },
        taxClassId: null,
      },
    ],
  };
  const c = cartTotals(cart, { pricingMode: "exclusive", taxRates: [], at: Date.now() });
  const totals: SaleCompletePayload["totals"] = {
    subtotalMinor: Number(c.subtotal.minor),
    lineDiscountMinor: Number(c.lineDiscountTotal.minor),
    orderDiscountMinor: Number(c.orderDiscountTotal.minor),
    netMinor: Number(c.net.minor),
    taxTotalMinor: Number(c.taxTotal.minor),
    totalMinor: Number(c.total.minor),
    cashRoundingMinor: Number(c.cashRounding.minor),
    payableMinor: Number(c.payable.minor),
    changeMinor: 0,
    loyaltyEarned: 0,
    loyaltyRedeemed: 0,
    ...opts.overrideTotals,
  };
  const saleId = opts.saleId ?? uuidv7();
  return {
    saleId,
    receiptNo: `MN-01-${opts.receiptSeq}`,
    receiptSeq: opts.receiptSeq,
    terminalId: opts.terminalId,
    locationId,
    channel: "pos",
    businessDate: "2026-12-31",
    occurredAt: opts.occurredAt ?? new Date().toISOString(),
    currency,
    pricingMode: "exclusive",
    taxRates: [],
    lines: [{ variantId: opts.variantId, qtyMilli, unitPriceMinor, taxClassId: null }],
    tenders: opts.tenders ?? [{ kind: "cash", amountMinor: Number(c.payable.minor) }],
    ...(opts.customerId ? { customerId: opts.customerId } : {}),
    ...(opts.availableCreditMinor !== undefined
      ? { availableCreditMinor: opts.availableCreditMinor }
      : {}),
    totals,
  };
}

async function push(token: string, terminalId: string, seq: number, payload: SaleCompletePayload) {
  return req("POST", "/sync/v1/push", {
    token,
    payload: {
      terminalId,
      protocol: 1,
      commands: [
        {
          commandId: uuidv7(),
          terminalSeq: seq,
          type: "sale.complete",
          occurredAt: payload.occurredAt,
          payload,
        },
      ],
    },
  });
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  tdb = new TenantDatabase(customer.creds.roles.app.url);
  await insertUser(appSql, owner);
  await insertUser(appSql, platformUser);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${platformUser})`;

  const demo = await seedDemoTenant(appSql, {
    tenantId,
    name: "Sales Shop",
    members: [{ userId: owner, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  locationId = demo.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(
    testConfig(customer.creds.roles.app.url, { multiTenant: true, licencePublicKey: pubRaw }),
    { testIdentity: headerIdentity },
  ));
  await app.ready();

  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-sales",
    instanceId: "inst-sales",
    modules: [],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const lic = await req("POST", "/licence", {
    user: platformUser,
    payload: signLicence(payload, privateKey),
  });
  expect(lic.statusCode).toBe(200);
}, 180_000);

afterAll(async () => {
  await app?.close();
  await tdb?.close();
  await customer?.cleanup();
});

describe("sale.complete ingestion (§5)", () => {
  it("ingests a matching sale once, moves stock, and is idempotent on replay (C2)", async () => {
    const variant = await makeVariant("SALE-1", "Sale item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("SALE1");
    const token = await enrol(terminal);
    const sale = buildSale({ terminalId: terminal, variantId: variant, receiptSeq: 1 });
    // One fixed command envelope: a crash-resend repeats the exact command_id, which
    // the sync layer dedups (C2) — the realistic idempotency path a terminal takes.
    const batch = {
      terminalId: terminal,
      protocol: 1 as const,
      commands: [
        {
          commandId: uuidv7(),
          terminalSeq: 0,
          type: "sale.complete",
          occurredAt: sale.occurredAt,
          payload: sale,
        },
      ],
    };

    const first = await req("POST", "/sync/v1/push", { token, payload: batch });
    expect(first.statusCode).toBe(200);
    const r0 = first.json().results[0];
    expect(r0.status).toBe("applied");
    expect(r0.flags).not.toContain("total_mismatch");

    // The sale, its single line and its cash tender are written once.
    const rows = (await withTenant(
      (ctx) => ctx.tx`
        select
          (select count(*)::int from sales where id = ${sale.saleId}) as sales,
          (select count(*)::int from sale_lines where sale_id = ${sale.saleId}) as lines,
          (select count(*)::int from sale_tenders where sale_id = ${sale.saleId}) as tenders
      `,
    )) as unknown as { sales: number; lines: number; tenders: number }[];
    expect(rows[0]).toEqual({ sales: 1, lines: 1, tenders: 1 });

    // Stock fell by the sold quantity (10 - 1 = 9 units).
    const level = await req(
      "GET",
      `/inventory/levels/one?variantId=${variant}&locationId=${locationId}`,
      { user: owner },
    );
    expect(level.json().level.qtyMilli).toBe(9_000);

    // Replay the exact command three times → still one sale, flagged duplicate (C2).
    for (let i = 0; i < 3; i++) {
      const replay = await req("POST", "/sync/v1/push", { token, payload: batch });
      expect(replay.json().results[0].status).toBe("duplicate");
    }
    const after = (await withTenant(
      (ctx) => ctx.tx`select count(*)::int as n from sales where id = ${sale.saleId}`,
    )) as unknown as { n: number }[];
    expect(after[0]?.n).toBe(1);
  });

  it("flags a total disagreement and keeps the terminal's declared amount (§1.4)", async () => {
    const variant = await makeVariant("SALE-2", "Mismatch item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("SALE2");
    const token = await enrol(terminal);
    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      overrideTotals: { payableMinor: 49_000, totalMinor: 49_000 },
      tenders: [{ kind: "cash", amountMinor: 49_000 }],
    });
    const res = await push(token, terminal, 0, sale);
    expect(res.json().results[0].flags).toContain("total_mismatch");

    const row = (await withTenant(
      (ctx) => ctx.tx`select payable_minor, flags from sales where id = ${sale.saleId}`,
    )) as unknown as { payable_minor: string; flags: string[] }[];
    expect(Number(row[0]?.payable_minor)).toBe(49_000); // declared amount kept, not rewritten
    expect(row[0]?.flags).toContain("total_mismatch");
  });

  it("flags a look-alike second sale as a possible duplicate (C3)", async () => {
    const variant = await makeVariant("SALE-3", "Dup item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("SALE3");
    const token = await enrol(terminal);
    const at = new Date().toISOString();
    const a = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      occurredAt: at,
    });
    const b = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 2,
      occurredAt: at,
    });

    expect((await push(token, terminal, 0, a)).json().results[0].status).toBe("applied");
    const second = await push(token, terminal, 1, b);
    expect(second.json().results[0].flags).toContain("possible_duplicate");
  });

  it("flags a credit sale over the available limit (C8)", async () => {
    const variant = await makeVariant("SALE-4", "Credit item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("SALE4");
    const token = await enrol(terminal);
    const cust = uuidv7();
    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      customerId: cust,
      availableCreditMinor: 10_000, // less than the 50 000 charged on account
      tenders: [{ kind: "account", amountMinor: 50_000, customerId: cust }],
    });
    const res = await push(token, terminal, 0, sale);
    expect(res.json().results[0].flags).toContain("credit_over_limit");

    // The credit ledger recorded the debit (append-only).
    const led = (await withTenant(
      (ctx) => ctx.tx`
        select amount_minor from customer_credit_ledger where sale_id = ${sale.saleId}
      `,
    )) as unknown as { amount_minor: string }[];
    expect(Number(led[0]?.amount_minor)).toBe(50_000);
  });

  it("flags and surfaces a receipt-sequence gap", async () => {
    const variant = await makeVariant("SALE-5", "Gap item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("SALE5");
    const token = await enrol(terminal);
    const first = buildSale({ terminalId: terminal, variantId: variant, receiptSeq: 1 });
    const jump = buildSale({ terminalId: terminal, variantId: variant, receiptSeq: 4 });

    expect((await push(token, terminal, 0, first)).json().results[0].status).toBe("applied");
    const gap = await push(token, terminal, 1, jump);
    expect(gap.json().results[0].flags).toContain("receipt_gap");

    const gaps = await req("GET", `/sales/receipt-gaps?terminalId=${terminal}`, { user: owner });
    expect(gaps.statusCode).toBe(200);
    const missing = gaps.json().gaps.map((g: { missingSeq: number }) => g.missingSeq);
    expect(missing).toEqual(expect.arrayContaining([2, 3]));
  });
});

describe("sales read API (back office)", () => {
  it("lists sales and returns a sale with its lines and tenders", async () => {
    const variant = await makeVariant("READ-1", "Read item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("READ1");
    const token = await enrol(terminal);
    const sale = buildSale({ terminalId: terminal, variantId: variant, receiptSeq: 1 });
    expect((await push(token, terminal, 0, sale)).json().results[0].status).toBe("applied");

    const list = await req("GET", `/sales?terminalId=${terminal}`, { user: owner });
    expect(list.statusCode).toBe(200);
    expect(list.json().sales.some((s: { id: string }) => s.id === sale.saleId)).toBe(true);

    const detail = await req("GET", `/sales/${sale.saleId}`, { user: owner });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().sale.lines).toHaveLength(1);
    expect(detail.json().sale.tenders[0].kind).toBe("cash");
  });
});
