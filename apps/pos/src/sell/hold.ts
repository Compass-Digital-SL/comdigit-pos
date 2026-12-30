/**
 * Hold / recall of in-progress sales (T22, F6).
 *
 * A cashier can park the current draft to serve another customer, then recall it.
 * Held sales live in memory for the shift here; durable persistence to the local
 * store is a thin follow-up on the storage driver (they are not yet committed
 * commands, so they never sync). The list is small, so this is plain data + list
 * operations, kept pure and testable.
 */

import type { HeldSale, SaleDraft } from "./types.js";

/** A short recall label: customer name if attached, else the line count. */
export function heldLabel(draft: SaleDraft): string {
  if (draft.customer) return draft.customer.name;
  const n = draft.lines.length;
  return `${n} ${n === 1 ? "line" : "lines"}`;
}

export class HoldStore {
  private readonly held = new Map<string, HeldSale>();
  private readonly newId: () => string;

  constructor(newId: () => string = () => crypto.randomUUID()) {
    this.newId = newId;
  }

  /** Park a draft; returns the held record. An empty draft is refused. */
  hold(draft: SaleDraft, now: string): HeldSale {
    if (draft.lines.length === 0) throw new Error("cannot hold an empty sale");
    const entry: HeldSale = { id: this.newId(), draft, heldAt: now, label: heldLabel(draft) };
    this.held.set(entry.id, entry);
    return entry;
  }

  /** All held sales, newest first. */
  list(): HeldSale[] {
    return [...this.held.values()].sort((a, b) => (a.heldAt < b.heldAt ? 1 : -1));
  }

  /** Recall (and remove) a held sale by id, or undefined if it is gone. */
  recall(id: string): HeldSale | undefined {
    const entry = this.held.get(id);
    if (entry) this.held.delete(id);
    return entry;
  }

  /** Drop a held sale without recalling it. */
  remove(id: string): void {
    this.held.delete(id);
  }

  get size(): number {
    return this.held.size;
  }
}
