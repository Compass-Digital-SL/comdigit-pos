/**
 * The `PaymentTerminal` adapter (ADR-0011, T23). In Release 1 shops use
 * **standalone** bank card machines: the cashier types the amount into the bank's
 * machine and the POS does not talk to it, so the two can disagree. This interface
 * is the seam a future bank ECR or Android smart-terminal adapter (R2) will
 * implement; R1 ships the **standalone (manual)** implementation below, which
 * captures the slip's result by manual entry and keeps a last-transaction record
 * so the "check the machine's last transaction before retrying" safeguard works.
 *
 * Pure and deterministic: the standalone adapter is just in-memory bookkeeping, no
 * IO, so the pay flow and its safeguards are unit-testable without hardware.
 */

import type { CardOutcome } from "./tender.js";

/** The result of a card operation (start/query/void/refund). */
export interface TerminalResult {
  readonly outcome: CardOutcome;
  /** Amount the operation was for, in minor units. */
  readonly amountMinor: bigint;
  readonly currency: string;
  /** The approval/auth code from the slip (approved only). */
  readonly approvalCode?: string;
  /** The last 4 digits of the card (approved only). */
  readonly last4?: string;
  /** A reference for a void/refund, entered from the bank machine. */
  readonly reference?: string;
  /** When the result was recorded (ISO 8601). */
  readonly at: string;
}

/** A line of a settlement report (ADR-0011 §4, entered/imported at shift close). */
export interface SettlementLine {
  readonly approvalCode: string;
  readonly last4: string;
  readonly amountMinor: bigint;
  readonly currency: string;
}

/**
 * The card-terminal seam. A standalone adapter captures results by manual entry;
 * an integrated adapter (R2) would drive the hardware. Every method is async so
 * an integrated adapter can await the device.
 */
export interface PaymentTerminal {
  /** Begin a payment for `amountMinor`. Standalone: returns `pending` (manual). */
  startPayment(input: { amountMinor: bigint; currency: string }): Promise<TerminalResult>;
  /** Cancel an in-flight payment (before a result is captured). */
  cancel(): Promise<TerminalResult>;
  /** The machine's last transaction — checked before retrying (avoids double charge). */
  queryLast(): Promise<TerminalResult | null>;
  /** Void a previously approved payment on the machine; returns the void reference. */
  void(input: { reference: string }): Promise<TerminalResult>;
  /** Refund an amount to a card (returns/refunds land in T24; seam defined now). */
  refund(input: {
    amountMinor: bigint;
    currency: string;
    reference?: string;
  }): Promise<TerminalResult>;
  /** The machine's settlement report for end-of-day matching (T25). */
  settlementReport(): Promise<readonly SettlementLine[]>;
}

/** A clock seam so the standalone adapter is deterministic in tests. */
export interface TerminalClock {
  now(): string;
}

/**
 * The standalone (manual) `PaymentTerminal` for R1. The POS does not talk to the
 * bank machine, so `startPayment` returns a `pending` marker — the cashier then
 * records the slip's outcome with {@link recordManualResult}. `queryLast` returns
 * the last recorded result so the cashier can check the machine before retrying an
 * uncertain payment. Voids and the settlement report are entered manually.
 */
export class StandalonePaymentTerminal implements PaymentTerminal {
  private last: TerminalResult | null = null;
  private readonly clock: TerminalClock;
  private readonly settlement: SettlementLine[] = [];

  constructor(clock: TerminalClock = { now: () => new Date().toISOString() }) {
    this.clock = clock;
  }

  async startPayment(input: { amountMinor: bigint; currency: string }): Promise<TerminalResult> {
    // The cashier types the amount into the bank machine; the POS only records the
    // outcome afterwards. Signal "pending" so the UI prompts for the slip result.
    return {
      outcome: "uncertain",
      amountMinor: input.amountMinor,
      currency: input.currency,
      at: this.clock.now(),
    };
  }

  /**
   * Record the slip's outcome the cashier read from the bank machine. This is the
   * manual counterpart of an integrated adapter's device response, and it is what
   * `queryLast` returns so a retry can be checked against the machine first.
   */
  recordManualResult(input: {
    outcome: CardOutcome;
    amountMinor: bigint;
    currency: string;
    approvalCode?: string;
    last4?: string;
  }): TerminalResult {
    const result: TerminalResult = {
      outcome: input.outcome,
      amountMinor: input.amountMinor,
      currency: input.currency,
      at: this.clock.now(),
      ...(input.approvalCode ? { approvalCode: input.approvalCode } : {}),
      ...(input.last4 ? { last4: input.last4 } : {}),
    };
    this.last = result;
    if (input.outcome === "approved" && input.approvalCode && input.last4) {
      this.settlement.push({
        approvalCode: input.approvalCode,
        last4: input.last4,
        amountMinor: input.amountMinor,
        currency: input.currency,
      });
    }
    return result;
  }

  async cancel(): Promise<TerminalResult> {
    const result: TerminalResult = {
      outcome: "cancelled",
      amountMinor: this.last?.amountMinor ?? 0n,
      currency: this.last?.currency ?? "LKR",
      at: this.clock.now(),
    };
    this.last = result;
    return result;
  }

  async queryLast(): Promise<TerminalResult | null> {
    return this.last;
  }

  async void(input: { reference: string }): Promise<TerminalResult> {
    const result: TerminalResult = {
      outcome: "cancelled",
      amountMinor: this.last?.amountMinor ?? 0n,
      currency: this.last?.currency ?? "LKR",
      reference: input.reference,
      at: this.clock.now(),
    };
    this.last = result;
    return result;
  }

  async refund(input: {
    amountMinor: bigint;
    currency: string;
    reference?: string;
  }): Promise<TerminalResult> {
    return {
      outcome: "approved",
      amountMinor: input.amountMinor,
      currency: input.currency,
      at: this.clock.now(),
      ...(input.reference ? { reference: input.reference } : {}),
    };
  }

  async settlementReport(): Promise<readonly SettlementLine[]> {
    return [...this.settlement];
  }
}
