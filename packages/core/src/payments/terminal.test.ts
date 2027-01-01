import { describe, expect, it } from "vitest";
import { StandalonePaymentTerminal } from "./terminal.js";

const clock = { now: () => "2026-12-31T00:00:00.000Z" };

describe("StandalonePaymentTerminal", () => {
  it("startPayment returns a pending (uncertain) result — the POS does not drive the machine", async () => {
    const t = new StandalonePaymentTerminal(clock);
    const r = await t.startPayment({ amountMinor: 5000n, currency: "LKR" });
    expect(r.outcome).toBe("uncertain");
    expect(r.amountMinor).toBe(5000n);
  });

  it("records a manual approved result and returns it from queryLast", async () => {
    const t = new StandalonePaymentTerminal(clock);
    await t.startPayment({ amountMinor: 5000n, currency: "LKR" });
    t.recordManualResult({
      outcome: "approved",
      amountMinor: 5000n,
      currency: "LKR",
      approvalCode: "0099",
      last4: "4242",
    });
    const last = await t.queryLast();
    expect(last?.outcome).toBe("approved");
    expect(last?.approvalCode).toBe("0099");
    const report = await t.settlementReport();
    expect(report).toEqual([
      { approvalCode: "0099", last4: "4242", amountMinor: 5000n, currency: "LKR" },
    ]);
  });

  it("voids with a reference", async () => {
    const t = new StandalonePaymentTerminal(clock);
    t.recordManualResult({
      outcome: "approved",
      amountMinor: 5000n,
      currency: "LKR",
      approvalCode: "A",
      last4: "4242",
    });
    const v = await t.void({ reference: "VOID-1" });
    expect(v.reference).toBe("VOID-1");
    expect((await t.queryLast())?.reference).toBe("VOID-1");
  });

  it("an uncertain result is not added to the settlement report", async () => {
    const t = new StandalonePaymentTerminal(clock);
    t.recordManualResult({ outcome: "uncertain", amountMinor: 5000n, currency: "LKR" });
    expect(await t.settlementReport()).toEqual([]);
    expect((await t.queryLast())?.outcome).toBe("uncertain");
  });
});
