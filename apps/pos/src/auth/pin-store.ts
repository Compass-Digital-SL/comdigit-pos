/**
 * Local cashier PIN store (T21, ADR-0009).
 *
 * Holds the per-device PIN verifier for each cashier, keyed by user id. Hashes
 * are populated from the `staff` pull scope (T20 sends memberships; the terminal
 * derives and stores the {@link PinHash} with its device pepper) and persisted
 * by the storage driver. It never holds the plaintext PIN. Verification runs
 * fully offline (sync-protocol §2.3).
 */

import { hashPin, type PinHash, verifyPin } from "./pin-kdf.js";

export class PinStore {
  private readonly hashes = new Map<string, PinHash>();

  constructor(
    private readonly pepper: string,
    initial: Readonly<Record<string, PinHash>> = {},
  ) {
    for (const [userId, hash] of Object.entries(initial)) this.hashes.set(userId, hash);
  }

  /** Set/replace a cashier's PIN. */
  async set(userId: string, pin: string): Promise<void> {
    this.hashes.set(userId, await hashPin(pin, this.pepper));
  }

  /** Install a precomputed hash (e.g. applied from a staff pull). */
  put(userId: string, hash: PinHash): void {
    this.hashes.set(userId, hash);
  }

  has(userId: string): boolean {
    return this.hashes.has(userId);
  }

  get size(): number {
    return this.hashes.size;
  }

  /** Verify a PIN against a specific cashier. */
  async verify(userId: string, pin: string): Promise<boolean> {
    const stored = this.hashes.get(userId);
    if (!stored) return false;
    return verifyPin(pin, this.pepper, stored);
  }

  /**
   * Find the cashier a PIN belongs to (shared-terminal fast switch). Returns the
   * matching user id, or undefined. Checks every cashier so timing does not
   * reveal which ids exist.
   */
  async identify(pin: string): Promise<string | undefined> {
    let match: string | undefined;
    for (const [userId, stored] of this.hashes) {
      if (await verifyPin(pin, this.pepper, stored)) match = match ?? userId;
    }
    return match;
  }

  /** Serialisable snapshot for persistence. */
  snapshot(): Record<string, PinHash> {
    return Object.fromEntries(this.hashes);
  }
}
