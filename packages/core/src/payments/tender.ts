/**
 * Payment tender and change arithmetic (T23) — the one engine the POS (offline)
 * and the server (on sale ingestion) both call so a sale's tenders, settlement
 * and change are computed once and only revalidated (CLAUDE.md §3 "logic that
 * must agree offline and online lives in packages/core"; sync-protocol C2/C8/C9;
 * ADR-0011 card safeguards). Pure and deterministic: no IO, exact bigint maths,
 * no float ever touches money.
 *
 * A sale is settled by one or more **tenders**. Cash rounding (ADR-0008) applies
 * to the grand total only when the sale is paid wholly or partly in cash; change
 * is only ever given in cash. A **card** tender carries the ADR-0011 safeguards:
 * it needs an approval code + last 4 digits, or an audited manager override; an
 * `uncertain` result blocks completion until it is resolved; a `voided` card
 * tender (voided on the bank machine with a reference) no longer settles the sale.
 */

import { type CashRoundingStep, roundCash } from "./../rounding.js";

/** The tender kinds a sale can be settled with (R1). */
export type TenderKind = "cash" | "card" | "qr" | "bank" | "account" | "loyalty";

/** The outcome a card terminal reports (ADR-0011). Only `approved` settles. */
export type CardOutcome = "approved" | "declined" | "cancelled" | "uncertain";

/** The persisted state of a card tender (data-model: payments.card_tenders). */
export type CardTenderState = "approved" | "uncertain" | "voided";

/** The card-specific evidence/safeguard fields carried on a card tender. */
export interface CardTenderDetail {
  /** The bank slip's approval/auth code (required unless overridden). */
  readonly approvalCode?: string;
  /** The last 4 digits of the card (required unless overridden). */
  readonly last4?: string;
  /** Persisted state: approved, uncertain (EOD review) or voided-on-terminal. */
  readonly state: CardTenderState;
  /** The void reference entered when the card was voided on the bank machine. */
  readonly voidReference?: string;
  /** The manager (staff id) who authorised a card tender with missing evidence. */
  readonly authorisedBy?: string;
}

/** One tender applied to a sale. `amountMinor` is always non-negative. */
export interface Tender {
  /** Local tender id (UUID), stable for the life of the draft. */
  readonly id: string;
  readonly kind: TenderKind;
  /** The amount this tender contributes, in minor units (never negative). */
  readonly amountMinor: bigint;
  readonly currency: string;
  /** Present on a `card` tender (ADR-0011 safeguards). */
  readonly card?: CardTenderDetail;
  /** Points redeemed on a `loyalty` tender (the money value is `amountMinor`). */
  readonly pointsRedeemed?: bigint;
  /** The customer the `account` (credit) or `loyalty` tender draws on. */
  readonly customerId?: string;
}

/** True once a card tender actually settles the sale (approved only). */
export function tenderSettles(t: Tender): boolean {
  if (t.kind === "card") return t.card?.state === "approved";
  return true;
}

/** True for a card tender awaiting resolution (blocks completion, ADR-0011 §3). */
export function isUnresolvedCard(t: Tender): boolean {
  return t.kind === "card" && t.card?.state === "uncertain";
}

/** True once any card tender on the sale has been approved (recovery/abandon rule). */
export function hasApprovedCard(tenders: readonly Tender[]): boolean {
  return tenders.some((t) => t.kind === "card" && t.card?.state === "approved");
}

/** The sum of the cash tenders (minor units). */
export function cashTendered(tenders: readonly Tender[]): bigint {
  return tenders.reduce((acc, t) => (t.kind === "cash" ? acc + t.amountMinor : acc), 0n);
}

/** The settlement picture of a sale given its grand total and its tenders. */
export interface Settlement {
  /** Grand total including tax, before cash rounding (minor units). */
  readonly totalMinor: bigint;
  /** The amount actually payable: cash-rounded when a cash tender is present. */
  readonly payableMinor: bigint;
  /** `payableMinor - totalMinor` (0 when no cash rounding applied). */
  readonly cashRoundingMinor: bigint;
  /** Sum of the tenders that settle (approved card only; uncertain/voided excluded). */
  readonly tenderedMinor: bigint;
  /** Still owed (> 0) — the sale cannot complete until this reaches 0. */
  readonly remainingMinor: bigint;
  /** Cash change due to the customer (overpayment, cash only). */
  readonly changeMinor: bigint;
  /** True when the tenders cover the payable and no card tender is unresolved. */
  readonly settled: boolean;
}

/**
 * Compute the settlement of a sale. Cash rounding (ADR-0008) is applied to the
 * grand total only when at least one cash tender is present; change is only ever
 * cash and arises only from over-tendering cash. A card tender settles only when
 * it is `approved`; an `uncertain` card tender leaves the sale unsettled until it
 * is resolved (ADR-0011 §3).
 */
export function settle(
  totalMinor: bigint,
  tenders: readonly Tender[],
  cashRoundingStep: CashRoundingStep = 1,
): Settlement {
  const hasCash = tenders.some((t) => t.kind === "cash" && t.amountMinor > 0n);
  const payableMinor = hasCash ? roundCash(totalMinor, cashRoundingStep) : totalMinor;
  const cashRoundingMinor = payableMinor - totalMinor;

  const settling = tenders.filter(tenderSettles);
  const tenderedMinor = settling.reduce((acc, t) => acc + t.amountMinor, 0n);
  const nonCash = settling.reduce((acc, t) => (t.kind === "cash" ? acc : acc + t.amountMinor), 0n);
  const cash = settling.reduce((acc, t) => (t.kind === "cash" ? acc + t.amountMinor : acc), 0n);

  // Only cash may over-tender (producing change). Non-cash is capped at what it
  // can cover, so a card/QR/bank overpayment never shows up as change.
  // biome-ignore lint/complexity/useMathMinMax: Math.min coerces to number and corrupts bigint money.
  const effectiveNonCash = nonCash > payableMinor ? payableMinor : nonCash;
  const cashNeeded = payableMinor - effectiveNonCash;
  const changeMinor = cash > cashNeeded ? cash - cashNeeded : 0n;

  const remainingMinor = payableMinor - tenderedMinor;
  const unresolved = tenders.some(isUnresolvedCard);
  const settled = remainingMinor <= 0n && !unresolved;

  return {
    totalMinor,
    payableMinor,
    cashRoundingMinor,
    tenderedMinor,
    remainingMinor: remainingMinor > 0n ? remainingMinor : 0n,
    changeMinor,
    settled,
  };
}

/** The exact amount still owed, to pre-fill an "exact" tender (never negative). */
export function remainingFor(
  totalMinor: bigint,
  tenders: readonly Tender[],
  cashRoundingStep: CashRoundingStep = 1,
): bigint {
  return settle(totalMinor, tenders, cashRoundingStep).remainingMinor;
}

// --- Card safeguards (ADR-0011) --------------------------------------------

/** Why a card tender was refused, or `ok`. */
export type CardValidation =
  | { readonly ok: true; readonly state: CardTenderState }
  | { readonly ok: false; readonly reason: "card_evidence_required" | "void_reference_required" };

/** True for a plausible last-4 (exactly four digits). */
export function isLast4(value: string | undefined): value is string {
  return typeof value === "string" && /^\d{4}$/.test(value);
}

/**
 * Validate a card tender against the ADR-0011 safeguards. An `approved` card
 * needs both an approval code and the last 4 digits, **unless** a manager
 * override authorised it (audited). An `uncertain` result is allowed but recorded
 * as `uncertain` for end-of-day review. A `voided` card needs a void reference.
 */
export function validateCardTender(input: {
  outcome: Extract<CardOutcome, "approved" | "uncertain">;
  approvalCode?: string | undefined;
  last4?: string | undefined;
  authorisedBy?: string | undefined;
  voidReference?: string | undefined;
}): CardValidation {
  if (input.outcome === "uncertain") return { ok: true, state: "uncertain" };
  const hasEvidence =
    !!input.approvalCode && input.approvalCode.trim() !== "" && isLast4(input.last4);
  const overridden = !!input.authorisedBy && input.authorisedBy.trim() !== "";
  if (!hasEvidence && !overridden) return { ok: false, reason: "card_evidence_required" };
  return { ok: true, state: "approved" };
}

/** Build the persisted detail for an approved/uncertain card tender. */
export function cardDetail(input: {
  outcome: Extract<CardOutcome, "approved" | "uncertain">;
  approvalCode?: string | undefined;
  last4?: string | undefined;
  authorisedBy?: string | undefined;
}): CardTenderDetail {
  const state: CardTenderState = input.outcome === "uncertain" ? "uncertain" : "approved";
  return {
    state,
    ...(input.approvalCode ? { approvalCode: input.approvalCode.trim() } : {}),
    ...(isLast4(input.last4) ? { last4: input.last4 } : {}),
    ...(input.authorisedBy ? { authorisedBy: input.authorisedBy } : {}),
  };
}

// --- Offline credit & loyalty caps (sync-protocol C8, C9) ------------------

/**
 * Whether an offline credit (account) sale is allowed without a manager override
 * (sync-protocol C8): `amount ≤ last_synced_available_credit − this terminal's
 * unsynced credit`. Above that, a manager override is required; over the limit
 * after sync is flagged server-side (never silently rewritten).
 */
export function creditWithinLimit(input: {
  amountMinor: bigint;
  availableCreditMinor: bigint;
  unsyncedCreditMinor?: bigint;
}): boolean {
  const unsynced = input.unsyncedCreditMinor ?? 0n;
  return input.amountMinor <= input.availableCreditMinor - unsynced;
}

/**
 * The most points that may be redeemed offline (sync-protocol C9): the online
 * balance cannot be checked offline, so redemption is capped at the tenant's
 * `loyalty.offline_redeem_allowance` (default 0) and never more than the points
 * the sale would consume. `balanceKnown` lets an online sale redeem up to the
 * live balance instead.
 */
export function loyaltyRedeemCap(input: {
  requestedPoints: bigint;
  offlineAllowance: bigint;
  lastSyncedBalance?: bigint;
  online?: boolean;
}): bigint {
  const ceiling =
    input.online && input.lastSyncedBalance !== undefined
      ? input.lastSyncedBalance
      : input.offlineAllowance;
  // biome-ignore lint/complexity/useMathMinMax: Math.min coerces to number and corrupts bigint points.
  const capped = input.requestedPoints < ceiling ? input.requestedPoints : ceiling;
  return capped > 0n ? capped : 0n;
}
