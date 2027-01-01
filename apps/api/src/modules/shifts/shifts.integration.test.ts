import { generateKeyPairSync } from "node:crypto";
import type {
  CardSettlementInput,
  ReturnCompletePayload,
  SaleCompletePayload,
  ShiftDetail,
  ShiftReport,
} from "@comdigit/contracts";
import { type Cart, cartTotals, countedCash, money } from "@comdigit/core";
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
 * T25 acceptance, against a real database: `shift.*` commands driven through the live
 * `/sync/v1/push` endpoint, the path a terminal uses. Covers the expected-cash
 * formula, replay, the business date under a skewed clock (C12), an N-1 terminal, Z
 * immutability, the no-sale loss-prevention record and card reconciliation.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

const BUSINESS_DATE = "2026-12-31";
const PRICE = 50_000;

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;
let tdb: TenantDatabase;

const tenantId = uuidv7();
const owner = uuidv7();
const cashier = uuidv7();
const manager = uuidv7();
const branchManager = uuidv7();
const platformUser = uuidv7();
let locationId = "";
let branchId = "";
let variantId = "";
let tills = 0;

function req(
  method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
  url: string,
  opts: { user?: string; token?: string; payload?: unknown; ip?: string },
) {
  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.user === branchManager) headers["x-location-id"] = branchId;
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.ip ? { remoteAddress: opts.ip } : {}),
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
    // Enrolment is rate-limited per address; each till is its own machine.
    ip: `10.0.0.${++tills}`,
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

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  tdb = new TenantDatabase(customer.creds.roles.app.url);
  await insertUser(appSql, owner);
  await insertUser(appSql, cashier);
  await insertUser(appSql, manager);
  await insertUser(appSql, branchManager);
  await insertUser(appSql, platformUser);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${platformUser})`;

  const demo = await seedDemoTenant(appSql, {
    tenantId,
    name: "Shift Shop",
    members: [
      { userId: owner, roleKeys: ["owner"], defaultLocationCode: "MAIN" },
      { userId: cashier, roleKeys: ["cashier"], defaultLocationCode: "MAIN" },
      { userId: manager, roleKeys: ["manager"], defaultLocationCode: "MAIN" },
      { userId: branchManager, roleKeys: ["manager"], roleLocationCode: "BR01" },
    ],
  });
  locationId = demo.locationIdsByCode.MAIN as string;
  branchId = demo.locationIdsByCode.BR01 as string;

  ({ app } = await buildApp(
    testConfig(customer.creds.roles.app.url, { multiTenant: true, licencePublicKey: pubRaw }),
    { testIdentity: headerIdentity },
  ));
  await app.ready();

  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-shifts",
    instanceId: "inst-shifts",
    modules: ["pos-core"],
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
  variantId = await makeVariant("SHIFT-1", "Shift item");
  await stock(variantId, 1_000_000);
}, 180_000);

afterAll(async () => {
  await app?.close();
  await tdb?.close();
  await customer?.cleanup();
});

interface Result {
  status: string;
  flags: string[];
  reason?: string;
}

/** A till with its own command sequence, as one real terminal would push. */
class Till {
  private seq = 0;
  private receipt = 0;
  shiftId: string = uuidv7();

  private constructor(
    readonly id: string,
    readonly token: string,
  ) {}

  static async create(code: string): Promise<Till> {
    const id = await makeTerminal(code);
    return new Till(id, await enrol(id));
  }

  async send(type: string, payload: object, commandId = uuidv7()): Promise<Result> {
    const res = await req("POST", "/sync/v1/push", {
      token: this.token,
      payload: {
        terminalId: this.id,
        protocol: 1,
        commands: [
          {
            commandId,
            terminalSeq: this.seq++,
            type,
            occurredAt: new Date().toISOString(),
            payload,
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    return res.json().results[0] as Result;
  }

  open(over: object = {}): Promise<Result> {
    return this.send("shift.open", {
      shiftId: this.shiftId,
      terminalId: this.id,
      businessDate: BUSINESS_DATE,
      openedAt: new Date().toISOString(),
      openedBy: cashier,
      floatMinor: 100_000,
      currency: "LKR",
      ...over,
    });
  }

  cash(
    kind: "paid_in" | "paid_out" | "no_sale",
    amountMinor: number,
    over: object = {},
  ): Promise<Result> {
    return this.send("shift.cash_movement", {
      shiftId: this.shiftId,
      terminalId: this.id,
      kind,
      amountMinor,
      reason: kind === "no_sale" ? undefined : "petty cash",
      actorId: cashier,
      authorisedBy: manager,
      occurredAt: new Date().toISOString(),
      ...over,
    });
  }

  salePayload(
    tenders: SaleCompletePayload["tenders"] = [{ kind: "cash", amountMinor: PRICE }],
    over: Partial<SaleCompletePayload> = {},
  ): SaleCompletePayload {
    const cart: Cart = {
      currency: "LKR",
      lines: [{ unitPrice: money(PRICE, "LKR"), qty: { milli: 1000n }, taxClassId: null }],
    };
    const c = cartTotals(cart, { pricingMode: "exclusive", taxRates: [], at: Date.now() });
    const payable = Number(c.payable.minor);
    const receiptSeq = ++this.receipt;
    return {
      saleId: uuidv7(),
      receiptNo: `${this.id.slice(-6)}-${receiptSeq}`,
      receiptSeq,
      terminalId: this.id,
      locationId,
      channel: "pos",
      businessDate: BUSINESS_DATE,
      shiftId: this.shiftId,
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      pricingMode: "exclusive",
      taxRates: [],
      lines: [{ variantId, qtyMilli: 1000, unitPriceMinor: PRICE, taxClassId: null }],
      tenders,
      totals: {
        subtotalMinor: Number(c.subtotal.minor),
        lineDiscountMinor: 0,
        orderDiscountMinor: 0,
        netMinor: Number(c.net.minor),
        taxTotalMinor: Number(c.taxTotal.minor),
        totalMinor: Number(c.total.minor),
        cashRoundingMinor: 0,
        payableMinor: payable,
        changeMinor: tenders.reduce((n, t) => n + t.amountMinor, 0) - payable,
        loyaltyEarned: 0,
        loyaltyRedeemed: 0,
      },
      ...over,
    };
  }

  async sale(
    tenders?: SaleCompletePayload["tenders"],
    over?: Partial<SaleCompletePayload>,
  ): Promise<{ saleId: string; result: Result }> {
    const payload = this.salePayload(tenders, over);
    return { saleId: payload.saleId, result: await this.send("sale.complete", payload) };
  }

  card(approvalCode: string, last4: string, state: "approved" | "uncertain" = "approved") {
    return this.sale([{ kind: "card", amountMinor: PRICE, card: { approvalCode, last4, state } }]);
  }

  async close(
    countedMinor: number,
    opts: { settlement?: CardSettlementInput; declared?: Partial<ShiftReport>; over?: object } = {},
  ): Promise<Result> {
    const x = await getShift(this.shiftId);
    const counts = [{ denominationMinor: 100, quantity: countedMinor / 100 }];
    expect(countedCash(counts)).toBe(BigInt(countedMinor));
    return this.send("shift.close", {
      shiftId: this.shiftId,
      terminalId: this.id,
      closedAt: new Date().toISOString(),
      closedBy: cashier,
      counts,
      countedMinor,
      declared: { ...x.report, ...opts.declared },
      ...(opts.settlement ? { settlement: opts.settlement } : {}),
      ...opts.over,
    });
  }
}

async function getShift(id: string, user = owner): Promise<ShiftDetail> {
  const res = await req("GET", `/shifts/${id}`, { user });
  expect(res.statusCode).toBe(200);
  return res.json().shift as ShiftDetail;
}

async function rows<T>(query: (ctx: RouteContext) => unknown): Promise<T[]> {
  return (await withTenant(async (ctx) => query(ctx) as Promise<unknown>)) as T[];
}

const outboxTopics = (shiftId: string): Promise<{ topic: string }[]> =>
  rows(
    (ctx) => ctx.tx`
      select topic from outbox where payload->>'shiftId' = ${shiftId} order by topic
    `,
  );

describe("shift lifecycle", () => {
  it("derives expected cash as float + sales − change − refunds + paid in − paid out", async () => {
    const till = await Till.create("SH1");
    expect((await till.open()).status).toBe("applied");
    const sold = await till.sale([{ kind: "cash", amountMinor: 60_000 }]);
    expect(sold.result).toMatchObject({ status: "applied", flags: [] });
    await till.sale();
    expect((await till.cash("paid_in", 20_000)).flags).toEqual([]);
    expect((await till.cash("paid_out", 5_000)).flags).toEqual([]);
    await till.cash("no_sale", 0);
    const refund: ReturnCompletePayload = {
      saleId: uuidv7(),
      originalSaleId: sold.saleId,
      blind: false,
      terminalId: till.id,
      locationId,
      reason: "damaged",
      businessDate: BUSINESS_DATE,
      shiftId: till.shiftId,
      occurredAt: new Date().toISOString(),
      currency: "LKR",
      lines: [{ saleLineNo: 1, variantId, qtyMilli: 1000, disposition: "restock" }],
      refunds: [{ kind: "cash", amountMinor: PRICE }],
      loyaltyReversed: 0,
    };
    expect((await till.send("return.complete", refund)).status).toBe("applied");

    const x = await getShift(till.shiftId);
    const expected = 100_000 + 110_000 - 10_000 - 50_000 + 20_000 - 5_000;
    expect(x.report.cash).toEqual({
      floatMinor: 100_000,
      salesMinor: 110_000,
      changeMinor: 10_000,
      refundsMinor: 50_000,
      paidInMinor: 20_000,
      paidOutMinor: 5_000,
      expectedMinor: expected,
    });
    // The summary keeps the expected figure back until the count is in.
    expect(x).toMatchObject({ status: "open", expectedMinor: null, countedMinor: null });

    const closed = await till.close(expected);
    expect(closed).toMatchObject({ status: "applied", flags: [] });
    const z = await getShift(till.shiftId);
    expect(z).toMatchObject({
      status: "closed",
      expectedMinor: expected,
      countedMinor: expected,
      varianceMinor: 0,
      varianceFlagged: false,
    });
    expect(z.report).toMatchObject({ salesCount: 2, returnsCount: 1, noSaleCount: 1 });
    expect(z.report.tenders).toEqual([{ kind: "cash", count: 2, amountMinor: 110_000 }]);
    expect(await outboxTopics(till.shiftId)).toEqual([{ topic: "shift.closed" }]);
  });

  it("applies a replayed command once", async () => {
    const till = await Till.create("SH2");
    await till.open();
    const commandId = uuidv7();
    const payload = till.salePayload();
    await till.send("sale.complete", payload, commandId);
    const replay = await till.send("sale.complete", payload, commandId);
    expect(replay.status).toBe("duplicate");
    expect((await getShift(till.shiftId)).report.cash.expectedMinor).toBe(150_000);
  });

  it("refuses a second open shift and a shift owned by another terminal", async () => {
    const till = await Till.create("SH3");
    await till.open();
    expect((await till.open({ shiftId: uuidv7() })).status).toBe("quarantined");

    const other = await Till.create("SH4");
    other.shiftId = till.shiftId;
    expect((await other.cash("paid_in", 1_000)).status).toBe("quarantined");
    expect((await till.open({ shiftId: uuidv7(), terminalId: other.id })).status).toBe(
      "quarantined",
    );
    expect((await getShift(till.shiftId)).report.cash.paidInMinor).toBe(0);
  });

  it("takes the business date from the shift when the terminal clock is skewed (C12)", async () => {
    const till = await Till.create("SH5");
    await till.open();
    const { saleId, result } = await till.sale(undefined, {
      businessDate: "2031-06-09",
      occurredAt: "2031-06-09T03:00:00.000Z",
    });
    expect(result.flags).toContain("business_date_corrected");
    const [sale] = await rows<{ d: string }>(
      (ctx) => ctx.tx`select business_date::text as d from sales where id = ${saleId}`,
    );
    const [cash] = await rows<{ d: string }>(
      (ctx) =>
        ctx.tx`select business_date::text as d from cash_movements where sale_id = ${saleId}`,
    );
    expect([sale?.d, cash?.d]).toEqual([BUSINESS_DATE, BUSINESS_DATE]);
  });

  it("links an N-1 sale to the open shift, and stores it without one", async () => {
    const till = await Till.create("SH6");
    const before = till.salePayload();
    delete before.shiftId;
    expect((await till.send("sale.complete", before)).status).toBe("applied");
    await till.open();
    const during = till.salePayload();
    delete during.shiftId;
    expect((await till.send("sale.complete", during)).status).toBe("applied");
    expect((await getShift(till.shiftId)).report).toMatchObject({ salesCount: 1 });
  });

  it("freezes the Z: no update, no delete, and a late sale leaves it unchanged", async () => {
    const till = await Till.create("SH7");
    await till.open();
    await till.close(100_000);
    const z = await getShift(till.shiftId);

    const late = await till.sale();
    expect(late.result).toMatchObject({ status: "applied" });
    expect(late.result.flags).toContain("shift_closed");
    const after = await getShift(till.shiftId);
    expect(after.report).toEqual(z.report);
    expect(after.expectedMinor).toBe(z.expectedMinor);
    expect(after.lateCashMinor).toBe(PRICE);

    await expect(
      withTenant((ctx) => ctx.tx`update shifts set counted_minor = 1 where id = ${till.shiftId}`),
    ).rejects.toThrow(/immutable/);
    await expect(
      withTenant((ctx) => ctx.tx`delete from shifts where id = ${till.shiftId}`),
    ).rejects.toThrow();
    await expect(
      withTenant(
        (ctx) =>
          ctx.tx`update cash_movements set amount_minor = 1 where shift_id = ${till.shiftId}`,
      ),
    ).rejects.toThrow(/permission denied/);
    expect((await till.close(100_000)).status).toBe("quarantined");
  });

  it("raises a variance alert over the limit and a mismatch when the Z disagrees", async () => {
    const till = await Till.create("SH8");
    await till.open();
    const closed = await till.close(89_900, { declared: { salesCount: 7 } });
    expect(closed.flags).toEqual(["cash_variance", "z_mismatch"]);
    expect(await getShift(till.shiftId)).toMatchObject({
      varianceMinor: -10_100,
      varianceFlagged: true,
    });
    expect((await outboxTopics(till.shiftId)).map((r) => r.topic)).toEqual([
      "shift.cash_variance",
      "shift.closed",
    ]);
    const list = await req("GET", "/shifts?review=variance", { user: owner });
    expect(list.json().shifts.map((s: { id: string }) => s.id)).toEqual([till.shiftId]);

    const exact = await Till.create("SH9");
    await exact.open();
    expect((await exact.close(90_000)).flags).toEqual([]);
  });

  it("quarantines a count that does not add up, leaving the shift open", async () => {
    const till = await Till.create("SH10");
    await till.open();
    const bad = await till.close(100_000, { over: { countedMinor: 1 } });
    expect(bad.status).toBe("quarantined");
    const shift = await getShift(till.shiftId);
    expect(shift).toMatchObject({ status: "open", counts: [] });
  });
});

describe("no-sale and loss prevention", () => {
  it("records every no-sale, flagging one that nobody was permitted to make", async () => {
    const till = await Till.create("NS1");
    await till.open();
    expect((await till.cash("no_sale", 0)).flags).toEqual([]);
    expect((await till.cash("no_sale", 0, { authorisedBy: undefined })).flags).toEqual([
      "unauthorised",
    ]);
    const list = await req("GET", `/shifts/cash-movements?kind=no_sale&shiftId=${till.shiftId}`, {
      user: manager,
    });
    expect(list.json().total).toBe(2);
    expect(list.json().movements.map((m: { authorised: boolean }) => m.authorised)).toEqual([
      false,
      true,
    ]);
    const audit = await rows<{ n: number }>(
      (ctx) => ctx.tx`
        select count(*)::int as n from audit_log
        where action = 'cash.no_sale' and entity_id = ${till.shiftId}
      `,
    );
    expect(audit[0]?.n).toBe(2);
  });
});

describe("card reconciliation", () => {
  it("matches every pair, lists the rest, and audits each resolution", async () => {
    const till = await Till.create("CR1");
    await till.open();
    await till.card("A100", "1111");
    await till.card("A200", "2222");
    await till.card("A300", "3333");
    const unsure = await till.card("A400", "4444", "uncertain");
    const closed = await till.close(100_000, {
      settlement: {
        source: "import",
        reference: "BATCH-9",
        reportedMinor: 3 * PRICE,
        lines: [
          { approvalCode: "a100", last4: "1111", amountMinor: PRICE },
          { approvalCode: "A200", last4: null, amountMinor: PRICE },
          { approvalCode: "B999", last4: "9999", amountMinor: PRICE },
        ],
      },
    });
    expect(closed.status).toBe("applied");
    expect(closed.flags).toEqual(["card_unmatched"]);

    const { cardItems, openCardItems } = await getShift(till.shiftId);
    const by = (s: string) => cardItems.filter((i) => i.status === s).map((i) => i.approvalCode);
    expect(by("matched").sort()).toEqual(["A100", "A200"]);
    expect(by("unmatched_pos")).toEqual(["A300"]);
    expect(by("unmatched_bank")).toEqual(["B999"]);
    expect(by("uncertain")).toEqual(["A400"]);
    expect(openCardItems).toBe(3);

    const item = (s: string) => cardItems.find((i) => i.status === s)?.id as string;
    const resolve = (id: string, resolution: string, user = manager) =>
      req("POST", `/shifts/card-items/${id}/resolve`, {
        user,
        payload: { resolution, note: "checked with the bank" },
      });
    expect((await resolve(item("uncertain"), "approved", cashier)).statusCode).toBe(403);
    expect((await resolve(item("uncertain"), "approved", branchManager)).statusCode).toBe(404);
    expect((await resolve(item("uncertain"), "explained")).statusCode).toBe(409);
    expect((await resolve(item("unmatched_pos"), "approved")).statusCode).toBe(409);
    expect((await resolve(item("matched"), "explained")).statusCode).toBe(409);

    expect((await resolve(item("uncertain"), "voided")).statusCode).toBe(200);
    expect((await resolve(item("uncertain"), "voided")).statusCode).toBe(409);
    expect((await resolve(item("unmatched_pos"), "explained")).statusCode).toBe(200);
    expect((await resolve(item("unmatched_bank"), "explained")).statusCode).toBe(200);

    const sale = await req("GET", `/sales/${unsure.saleId}`, { user: owner });
    expect(sale.json().sale.tenders[0].card.state).toBe("voided");
    expect((await getShift(till.shiftId)).openCardItems).toBe(0);
    const audit = await rows<{ n: number }>(
      (ctx) => ctx.tx`
        select count(*)::int as n from audit_log where action = 'shift.card_item.resolved'
      `,
    );
    expect(audit[0]?.n).toBe(3);
  });

  it("keeps an uncertain card open for review without a bank report, and never contradicts it", async () => {
    const till = await Till.create("CR4");
    await till.open();
    const unsure = await till.card("D1", "1111", "uncertain");
    await till.card("D2", "2222");
    expect((await till.close(100_000)).flags).toEqual(["card_not_reconciled"]);

    const shift = await getShift(till.shiftId);
    expect(shift.settlement).toBeNull();
    expect(shift.cardItems).toMatchObject([{ status: "uncertain", approvalCode: "D1" }]);
    const listed = async (review: string) => {
      const res = await req("GET", `/shifts?review=${review}&limit=200`, { user: owner });
      return (res.json().shifts as { id: string }[]).some((s) => s.id === till.shiftId);
    };
    expect(await listed("cards")).toBe(true);
    expect(await listed("no_report")).toBe(true);
    expect(await listed("variance")).toBe(false);

    // The terminal resolves it first; the back office may only agree.
    await rows(
      (ctx) => ctx.tx`update card_tenders set state = 'voided' where sale_id = ${unsure.saleId}`,
    );
    const resolve = (resolution: string) =>
      req("POST", `/shifts/card-items/${shift.cardItems[0]?.id}/resolve`, {
        user: manager,
        payload: { resolution, note: "checked with the bank" },
      });
    expect((await resolve("approved")).statusCode).toBe(409);
    expect((await getShift(till.shiftId)).openCardItems).toBe(1);
    expect((await resolve("voided")).statusCode).toBe(200);
    expect(await listed("cards")).toBe(false);
  });

  it("flags a close by someone without the permission, unless a manager approved", async () => {
    const alone = await Till.create("CR5");
    await alone.open();
    const over = { closedBy: "nobody" };
    expect((await alone.close(100_000, { over })).flags).toEqual(["unauthorised"]);
    const approved = await Till.create("CR6");
    await approved.open();
    const withManager = { over: { ...over, authorisedBy: manager } };
    expect((await approved.close(100_000, withManager)).flags).toEqual([]);
  });

  it("flags card sales closed without a bank report, and a total that disagrees", async () => {
    const none = await Till.create("CR2");
    await none.open();
    await none.card("C1", "1111");
    expect((await none.close(100_000)).flags).toEqual(["card_not_reconciled"]);

    const wrong = await Till.create("CR3");
    await wrong.open();
    await wrong.card("C2", "1111");
    const closed = await wrong.close(100_000, {
      settlement: {
        source: "manual",
        reportedMinor: PRICE + 1,
        lines: [{ approvalCode: "C2", last4: "1111", amountMinor: PRICE }],
      },
    });
    expect(closed.flags).toEqual(["settlement_total_mismatch"]);
  });
});

describe("back-office access", () => {
  it("needs shift.read and hides shifts at other locations", async () => {
    const till = await Till.create("AC1");
    await till.open();
    expect((await req("GET", "/shifts", { user: cashier })).statusCode).toBe(403);
    const list = await req("GET", "/shifts", { user: branchManager });
    expect(list.json()).toEqual({ shifts: [], total: 0 });
    const one = await req("GET", `/shifts/${till.shiftId}`, { user: branchManager });
    expect(one.statusCode).toBe(404);
    const cash = await req("GET", "/shifts/cash-movements", { user: branchManager });
    expect(cash.json().total).toBe(0);
  });
});
