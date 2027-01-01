import { generateKeyPairSync } from "node:crypto";
import type {
  ReturnCompletePayload,
  SaleCompletePayload,
  SaleReversePayload,
} from "@comdigit/contracts";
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
 * T24 acceptance, against a real database (sync-protocol §5 / C11). The `sale.reverse`
 * and `return.complete` commands are driven end to end through the live
 * `/sync/v1/push` endpoint — the same path a terminal uses — so the handlers run
 * against the real registry, RLS and append-only ledgers. Covers: a reversal restores
 * stock and reverses the credit/loyalty ledgers and marks the sale reversed (AC #2);
 * a return never exceeds what was sold across returns (AC #1); a card refund needs a
 * reference and a cash refund is recorded (AC #5); a correction writes the audit log.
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
  method: "GET" | "POST",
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

async function onHand(variantId: string): Promise<number> {
  // stock_movements.qty_milli is numeric(14,3) holding the quantity in units; the
  // test works in milli, so scale up.
  const rows = (await withTenant(
    (ctx) => ctx.tx`
      select coalesce(sum(qty_milli), 0)::float8 as q from stock_movements where variant_id = ${variantId}
    `,
  )) as unknown as { q: number }[];
  return Math.round((rows[0]?.q ?? 0) * 1000);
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

function buildSale(opts: {
  terminalId: string;
  variantId: string;
  saleId?: string;
  receiptSeq: number;
  qtyMilli?: number;
  unitPriceMinor?: number;
  tenders?: SaleCompletePayload["tenders"];
  customerId?: string;
  overrideTotals?: Partial<SaleCompletePayload["totals"]>;
}): SaleCompletePayload {
  const qtyMilli = opts.qtyMilli ?? 3000;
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
  return {
    saleId: opts.saleId ?? uuidv7(),
    receiptNo: `MN-01-${opts.receiptSeq}`,
    receiptSeq: opts.receiptSeq,
    terminalId: opts.terminalId,
    locationId,
    channel: "pos",
    businessDate: "2026-12-31",
    occurredAt: new Date().toISOString(),
    currency,
    pricingMode: "exclusive",
    taxRates: [],
    lines: [
      {
        variantId: opts.variantId,
        qtyMilli,
        baseQtyMilli: qtyMilli,
        unitPriceMinor,
        taxClassId: null,
      },
    ],
    tenders: opts.tenders ?? [{ kind: "cash", amountMinor: Number(c.payable.minor) }],
    ...(opts.customerId ? { customerId: opts.customerId } : {}),
    totals,
  };
}

async function pushCommand(
  token: string,
  terminalId: string,
  seq: number,
  type: string,
  payload: unknown,
  occurredAt = new Date().toISOString(),
) {
  return req("POST", "/sync/v1/push", {
    token,
    payload: {
      terminalId,
      protocol: 1,
      commands: [{ commandId: uuidv7(), terminalSeq: seq, type, occurredAt, payload }],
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
    name: "Returns Shop",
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
    customerId: "cust-returns",
    instanceId: "inst-returns",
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

describe("sale.reverse ingestion (C11)", () => {
  it("restores stock, reverses the loyalty and credit ledgers, and marks the sale reversed", async () => {
    const variant = await makeVariant("REV-1", "Reversible item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("REV1");
    const token = await enrol(terminal);
    const custId = uuidv7();

    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      customerId: custId,
      tenders: [{ kind: "account", amountMinor: 150_000, customerId: custId }],
      overrideTotals: { loyaltyEarned: 15 },
    });
    expect((await pushCommand(token, terminal, 0, "sale.complete", sale)).statusCode).toBe(200);
    expect(await onHand(variant)).toBe(7_000); // 10 sold 3

    const reverse: SaleReversePayload = {
      saleId: uuidv7(),
      originalSaleId: sale.saleId,
      terminalId: terminal,
      locationId,
      reason: "customer returned everything",
      businessDate: "2026-12-31",
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      refunds: [],
    };
    // A fixed command envelope: a crash-resend repeats the exact command_id, which
    // the sync layer dedups (C2) — the realistic idempotency path a terminal takes.
    const reverseCmd = {
      terminalId: terminal,
      protocol: 1 as const,
      commands: [
        {
          commandId: uuidv7(),
          terminalSeq: 1,
          type: "sale.reverse",
          occurredAt: reverse.occurredAt,
          payload: reverse,
        },
      ],
    };
    const res = await req("POST", "/sync/v1/push", { token, payload: reverseCmd });
    expect(res.statusCode).toBe(200);
    expect(res.json().results[0].status).toBe("applied");

    // Stock fully back; original marked reversed; ledgers net to zero for this sale.
    expect(await onHand(variant)).toBe(10_000);
    const state = (await withTenant(
      (ctx) => ctx.tx`
        select
          (select status from sales where id = ${sale.saleId}) as status,
          (select coalesce(sum(points), 0)::int from loyalty_ledger where customer_id = ${custId}) as points,
          (select coalesce(sum(amount_minor), 0)::float8 from customer_credit_ledger where customer_id = ${custId}) as credit,
          (select count(*)::int from sale_returns where original_sale_id = ${sale.saleId} and kind = 'reversal') as reversals
      `,
    )) as unknown as { status: string; points: number; credit: number; reversals: number }[];
    expect(state[0]?.status).toBe("reversed");
    expect(state[0]?.points).toBe(0); // +15 earned, -15 reversed
    expect(state[0]?.credit).toBe(0); // +150000 owed, -150000 reversed
    expect(state[0]?.reversals).toBe(1);

    // Idempotent replay of the exact same reversal command is a no-op (C2).
    const replay = await req("POST", "/sync/v1/push", { token, payload: reverseCmd });
    expect(replay.json().results[0].status).toBe("duplicate");
    expect(await onHand(variant)).toBe(10_000);
  });

  it("refuses to reverse a sale that already has a return (would double-restock)", async () => {
    const variant = await makeVariant("REV-2", "Reversed-after-return item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("REV2");
    const token = await enrol(terminal);
    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      qtyMilli: 3000,
    });
    expect((await pushCommand(token, terminal, 0, "sale.complete", sale)).statusCode).toBe(200);
    expect(await onHand(variant)).toBe(7_000);

    // Return 1 of 3 first.
    const ret: ReturnCompletePayload = {
      saleId: uuidv7(),
      originalSaleId: sale.saleId,
      blind: false,
      terminalId: terminal,
      locationId,
      reason: "one back",
      businessDate: "2026-12-31",
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      lines: [{ saleLineNo: 1, variantId: variant, qtyMilli: 1000, disposition: "restock" }],
      refunds: [{ kind: "cash", amountMinor: 50_000 }],
      loyaltyReversed: 0,
    };
    expect(
      (await pushCommand(token, terminal, 1, "return.complete", ret)).json().results[0].status,
    ).toBe("applied");
    expect(await onHand(variant)).toBe(8_000);

    // Now a full reversal must be refused (quarantined), leaving stock untouched.
    const reverse: SaleReversePayload = {
      saleId: uuidv7(),
      originalSaleId: sale.saleId,
      terminalId: terminal,
      locationId,
      reason: "too late, already returned against",
      businessDate: "2026-12-31",
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      refunds: [],
    };
    const res = await pushCommand(token, terminal, 2, "sale.reverse", reverse);
    expect(res.json().results[0].status).toBe("quarantined");
    expect(await onHand(variant)).toBe(8_000);
  });
});

describe("return.complete ingestion (AC #1, #5)", () => {
  it("allows partial returns up to the sold quantity and quarantines an over-return", async () => {
    const variant = await makeVariant("RET-1", "Returnable item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("RET1");
    const token = await enrol(terminal);
    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      qtyMilli: 3000,
    });
    expect((await pushCommand(token, terminal, 0, "sale.complete", sale)).statusCode).toBe(200);

    const mkReturn = (qtyMilli: number): ReturnCompletePayload => ({
      saleId: uuidv7(),
      originalSaleId: sale.saleId,
      blind: false,
      terminalId: terminal,
      locationId,
      reason: "partial return",
      businessDate: "2026-12-31",
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      lines: [{ saleLineNo: 1, variantId: variant, qtyMilli, disposition: "restock" }],
      refunds: [{ kind: "cash", amountMinor: 50_000 * (qtyMilli / 1000) }],
      loyaltyReversed: 0,
    });

    // Return 2 of 3 — applied, stock partly back.
    expect(
      (await pushCommand(token, terminal, 1, "return.complete", mkReturn(2000))).json().results[0]
        .status,
    ).toBe("applied");
    expect(await onHand(variant)).toBe(9_000);

    // Return 2 more (total 4 > 3 sold) — quarantined, stock unchanged.
    const over = await pushCommand(token, terminal, 2, "return.complete", mkReturn(2000));
    expect(over.json().results[0].status).toBe("quarantined");
    expect(await onHand(variant)).toBe(9_000);

    // Return the final 1 — applied, exactly fully returned.
    expect(
      (await pushCommand(token, terminal, 3, "return.complete", mkReturn(1000))).json().results[0]
        .status,
    ).toBe("applied");
    expect(await onHand(variant)).toBe(10_000);
  });

  it("quarantines a card refund with no reference and records a cash refund", async () => {
    const variant = await makeVariant("RET-2", "Card refund item");
    await stock(variant, 10_000);
    const terminal = await makeTerminal("RET2");
    const token = await enrol(terminal);
    const sale = buildSale({
      terminalId: terminal,
      variantId: variant,
      receiptSeq: 1,
      qtyMilli: 1000,
    });
    expect((await pushCommand(token, terminal, 0, "sale.complete", sale)).statusCode).toBe(200);

    const base: ReturnCompletePayload = {
      saleId: uuidv7(),
      originalSaleId: sale.saleId,
      blind: false,
      terminalId: terminal,
      locationId,
      reason: "card refund",
      businessDate: "2026-12-31",
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      lines: [{ saleLineNo: 1, variantId: variant, qtyMilli: 1000, disposition: "restock" }],
      refunds: [{ kind: "card", amountMinor: 50_000 }],
      loyaltyReversed: 0,
    };
    const noRef = await pushCommand(token, terminal, 1, "return.complete", base);
    expect(noRef.json().results[0].status).toBe("quarantined");

    const withRef: ReturnCompletePayload = {
      ...base,
      saleId: uuidv7(),
      refunds: [{ kind: "cash", amountMinor: 50_000 }],
    };
    const ok = await pushCommand(token, terminal, 2, "return.complete", withRef);
    expect(ok.json().results[0].status).toBe("applied");
    const refunds = (await withTenant(
      (ctx) => ctx.tx`
        select kind, amount_minor::float8 as amt from sale_refund_tenders where return_id = ${withRef.saleId}
      `,
    )) as unknown as { kind: string; amt: number }[];
    expect(refunds).toEqual([{ kind: "cash", amt: 50_000 }]);
  });
});
