/**
 * Cashier session lock (T21, pos-keymap.md `Ctrl+L`, ADR-0009 cashier switch).
 *
 * Tracks whether the terminal is locked, who the active cashier is, and when it
 * should auto-lock after idle. Pure logic over an injected clock so the
 * timeout behaviour is testable without timers. The UI calls `touch()` on
 * activity and polls `isAutoLockDue()` on a cheap interval.
 */

export interface SessionLockConfig {
  /** Idle time before the terminal auto-locks (ms). 0 disables auto-lock. */
  readonly autoLockMs: number;
}

export const DEFAULT_SESSION_LOCK: SessionLockConfig = {
  autoLockMs: 2 * 60_000,
};

export interface SessionState {
  readonly locked: boolean;
  readonly cashierId: string | undefined;
  readonly lastActivity: number;
}

export class SessionLock {
  private locked = true;
  private cashierId: string | undefined;
  private lastActivity = 0;

  constructor(private readonly config: SessionLockConfig = DEFAULT_SESSION_LOCK) {}

  state(): SessionState {
    return { locked: this.locked, cashierId: this.cashierId, lastActivity: this.lastActivity };
  }

  isLocked(): boolean {
    return this.locked;
  }

  /** Unlock for a verified cashier. Caller must have verified the PIN first. */
  unlock(cashierId: string, now: number): void {
    this.locked = false;
    this.cashierId = cashierId;
    this.lastActivity = now;
  }

  /** Lock the terminal (Ctrl+L, or auto-lock). Keeps the last cashier for the hint. */
  lock(): void {
    this.locked = true;
  }

  /** Register activity; resets the auto-lock idle timer. No-op while locked. */
  touch(now: number): void {
    if (!this.locked) this.lastActivity = now;
  }

  /** True when the idle timeout has elapsed and the terminal should lock. */
  isAutoLockDue(now: number): boolean {
    if (this.locked || this.config.autoLockMs <= 0) return false;
    return now - this.lastActivity >= this.config.autoLockMs;
  }

  /** Apply auto-lock if due. Returns true when it locked as a result. */
  enforceAutoLock(now: number): boolean {
    if (this.isAutoLockDue(now)) {
      this.lock();
      return true;
    }
    return false;
  }

  /**
   * Begin a cashier switch: lock immediately so the next cashier must enter
   * their own PIN. The new cashier is set on the following `unlock`.
   */
  beginCashierSwitch(): void {
    this.lock();
  }
}
