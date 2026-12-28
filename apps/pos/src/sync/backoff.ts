/**
 * Exponential backoff with full jitter for the sync loop (T21).
 *
 * Pure and deterministic given an injected jitter source, so retry timing is
 * testable. Used to space out `pull`/`push` retries after a network failure
 * without hammering a server that is briefly unreachable.
 */

export interface BackoffConfig {
  readonly baseMs: number;
  readonly maxMs: number;
  /** Returns a value in [0, 1); defaults to `Math.random`. */
  readonly jitter?: () => number;
}

export const DEFAULT_BACKOFF: BackoffConfig = {
  baseMs: 1_000,
  maxMs: 60_000,
};

export class Backoff {
  private attempt = 0;
  private readonly jitter: () => number;

  constructor(private readonly config: BackoffConfig = DEFAULT_BACKOFF) {
    this.jitter = config.jitter ?? Math.random;
  }

  /** Current failure streak. */
  get failures(): number {
    return this.attempt;
  }

  /** Record a failure and return the delay (ms) to wait before the next try. */
  nextDelay(): number {
    const exp = Math.min(this.config.maxMs, this.config.baseMs * 2 ** this.attempt);
    this.attempt += 1;
    // Full jitter: a uniform pick in [0, exp]. Smooths thundering herds when
    // many terminals reconnect at once (performance-budgets load scenario 1).
    return Math.floor(this.jitter() * exp);
  }

  /** Reset after a successful round. */
  reset(): void {
    this.attempt = 0;
  }
}
