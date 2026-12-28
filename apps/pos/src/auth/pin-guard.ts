/**
 * PIN attempt lockout (T21, ADR-0009: "lockout after failed attempts").
 *
 * Pure state machine over an injected clock (epoch ms) — no crypto, no IO — so
 * it is deterministic and fully unit-testable. The caller runs the async
 * {@link verifyPin} and reports the result here; this type decides whether the
 * terminal is currently locked out and for how long.
 */

export interface PinGuardConfig {
  /** Consecutive failures before a temporary lockout. */
  readonly maxAttempts: number;
  /** Lockout duration once `maxAttempts` is reached (ms). */
  readonly lockoutMs: number;
}

export const DEFAULT_PIN_GUARD: PinGuardConfig = {
  maxAttempts: 5,
  lockoutMs: 60_000,
};

export interface PinGuardStatus {
  readonly lockedOut: boolean;
  /** Attempts remaining before the next lockout (0 while locked out). */
  readonly remainingAttempts: number;
  /** Epoch ms the lockout ends, or `undefined` when not locked out. */
  readonly lockedUntil?: number;
}

export class PinGuard {
  private failed = 0;
  private lockedUntil = 0;

  constructor(private readonly config: PinGuardConfig = DEFAULT_PIN_GUARD) {}

  status(now: number): PinGuardStatus {
    if (this.lockedUntil > now) {
      return { lockedOut: true, remainingAttempts: 0, lockedUntil: this.lockedUntil };
    }
    return {
      lockedOut: false,
      remainingAttempts: Math.max(0, this.config.maxAttempts - this.failed),
    };
  }

  /** True when a PIN entry must be refused right now. */
  isLockedOut(now: number): boolean {
    return this.status(now).lockedOut;
  }

  /** Record a failed verification; may trigger a lockout. Returns new status. */
  recordFailure(now: number): PinGuardStatus {
    // A lockout that has elapsed resets the counter before counting this one.
    if (this.lockedUntil !== 0 && this.lockedUntil <= now) {
      this.failed = 0;
      this.lockedUntil = 0;
    }
    this.failed += 1;
    if (this.failed >= this.config.maxAttempts) {
      this.lockedUntil = now + this.config.lockoutMs;
    }
    return this.status(now);
  }

  /** Record a successful verification; clears all failure state. */
  recordSuccess(): void {
    this.failed = 0;
    this.lockedUntil = 0;
  }
}
