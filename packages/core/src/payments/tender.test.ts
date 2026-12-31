import { describe, expect, it } from "vitest";
import {
  cardDetail,
  creditWithinLimit,
  hasApprovedCard,
  loyaltyRedeemCap,
  remainingFor,
  settle,
  type Tender,
  tenderSettles,
  validateCardTender,
} from "./tender.js";

/** A cash tender helper. */
function cash(id: string, minor: bigint): Tender {
  return { id, kind: "cash", amountMinor: minor, currency: "LKR" };
}
function card(id: string, minor: bigint, state: "approved" | "uncertain" | "voided"): Tender {
  return {
    id,
    kind: "card",
    amountMinor: minor,
    currency: "LKR",
    card: { state, ...(state === "approved" ? { approvalCode: "A1", last4: "4242" } : {}) },
  };
}

describe("settle", () => {
  it("is unsettled until the tenders cover the payable", () => {
    const s = settle(10000n, [cash("c1", 6000n)]);
    expect(s.remainingMinor).toBe(4000n);
    expect(s.settled).toBe(false);
    expect(s.changeMinor).toBe(0n);
  });

  it("gives cash change on over-tender", () => {
    const s = settle(10000n, [cash("c1", 12000n)]);
    expect(s.remainingMinor).toBe(0n);
    expect(s.changeMinor).toBe(2000n);
    expect(s.settled).toBe(true);
  });

  it("applies cash rounding to the grand total only when a cash tender is present", () => {
    // 10003 rounds to 10000 at the 100-minor (LKR 1) step.
    const withCash = settle(10003n, [cash("c1", 10000n)], 100);
    expect(withCash.payableMinor).toBe(10000n);
    expect(withCash.cashRoundingMinor).toBe(-3n);
    expect(withCash.settled).toBe(true);

    const cardOnly = settle(10003n, [card("k1", 10003n, "approved")], 100);
    expect(cardOnly.payableMinor).toBe(10003n);
    expect(cardOnly.cashRoundingMinor).toBe(0n);
    expect(cardOnly.settled).toBe(true);
  });

  it("only counts an approved card toward settlement", () => {
    expect(settle(5000n, [card("k1", 5000n, "approved")]).settled).toBe(true);
    const uncertain = settle(5000n, [card("k1", 5000n, "uncertain")]);
    expect(uncertain.settled).toBe(false);
    expect(uncertain.remainingMinor).toBe(5000n);
    const voided = settle(5000n, [card("k1", 5000n, "voided")]);
    expect(voided.settled).toBe(false);
  });

  it("an unresolved (uncertain) card blocks completion even when otherwise covered", () => {
    const s = settle(5000n, [cash("c1", 5000n), card("k1", 1000n, "uncertain")]);
    // Cash alone covers the payable, but the uncertain card must be resolved first.
    expect(s.settled).toBe(false);
  });

  it("non-cash never produces change; only cash over-tender does", () => {
    const s = settle(5000n, [card("k1", 4000n, "approved"), cash("c1", 2000n)]);
    expect(s.changeMinor).toBe(1000n);
    expect(s.settled).toBe(true);
  });

  it("remainingFor pre-fills the exact outstanding amount", () => {
    expect(remainingFor(7500n, [cash("c1", 2500n)])).toBe(5000n);
    expect(remainingFor(7500n, [cash("c1", 9000n)])).toBe(0n);
  });
});

describe("card safeguards (ADR-0011)", () => {
  it("requires an approval code and last 4 for an approved card", () => {
    expect(validateCardTender({ outcome: "approved" })).toEqual({
      ok: false,
      reason: "card_evidence_required",
    });
    expect(
      validateCardTender({ outcome: "approved", approvalCode: "0099", last4: "4242" }),
    ).toEqual({ ok: true, state: "approved" });
  });

  it("rejects a malformed last 4", () => {
    expect(validateCardTender({ outcome: "approved", approvalCode: "0099", last4: "42" })).toEqual({
      ok: false,
      reason: "card_evidence_required",
    });
  });

  it("allows a manager override without the evidence (audited upstream)", () => {
    expect(validateCardTender({ outcome: "approved", authorisedBy: "mgr-1" })).toEqual({
      ok: true,
      state: "approved",
    });
  });

  it("records an uncertain result for end-of-day review", () => {
    expect(validateCardTender({ outcome: "uncertain" })).toEqual({ ok: true, state: "uncertain" });
    expect(cardDetail({ outcome: "uncertain" }).state).toBe("uncertain");
  });

  it("tenderSettles and hasApprovedCard reflect card state", () => {
    expect(tenderSettles(card("k", 1n, "approved"))).toBe(true);
    expect(tenderSettles(card("k", 1n, "uncertain"))).toBe(false);
    expect(hasApprovedCard([card("k", 1n, "approved")])).toBe(true);
    expect(hasApprovedCard([card("k", 1n, "uncertain")])).toBe(false);
  });
});

describe("offline caps (C8 credit, C9 loyalty)", () => {
  it("credit is within limit up to available minus unsynced (C8)", () => {
    expect(creditWithinLimit({ amountMinor: 3000n, availableCreditMinor: 5000n })).toBe(true);
    expect(
      creditWithinLimit({
        amountMinor: 3000n,
        availableCreditMinor: 5000n,
        unsyncedCreditMinor: 2500n,
      }),
    ).toBe(false);
    expect(creditWithinLimit({ amountMinor: 6000n, availableCreditMinor: 5000n })).toBe(false);
  });

  it("loyalty redemption is capped at the offline allowance (C9)", () => {
    expect(loyaltyRedeemCap({ requestedPoints: 500n, offlineAllowance: 0n })).toBe(0n);
    expect(loyaltyRedeemCap({ requestedPoints: 500n, offlineAllowance: 300n })).toBe(300n);
    expect(loyaltyRedeemCap({ requestedPoints: 200n, offlineAllowance: 300n })).toBe(200n);
  });

  it("an online sale may redeem up to the live balance", () => {
    expect(
      loyaltyRedeemCap({
        requestedPoints: 500n,
        offlineAllowance: 0n,
        lastSyncedBalance: 400n,
        online: true,
      }),
    ).toBe(400n);
  });
});
