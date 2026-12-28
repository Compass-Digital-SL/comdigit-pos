/**
 * Command outbox (T21, sync-protocol §2/§5).
 *
 * Holds completed commands awaiting push, in strict `terminal_seq` order. It is
 * the in-memory view of what the durable store persisted in the same local
 * transaction as the sale (ADR-0006). The client pushes batches (≤ 200 commands
 * or ≤ 1 MB) and acknowledges results; dedup on the server (`command_id`) makes
 * a resend after a crash safe.
 */

import type { Command, PushResult } from "./types.js";

export const MAX_BATCH_COMMANDS = 200;
export const MAX_BATCH_BYTES = 1_000_000;

/** Serialisable outbox state, for the driver to persist/restore. */
export interface OutboxSnapshot {
  readonly nextSeq: number;
  readonly commands: readonly Command[];
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export class Outbox {
  private commands: Command[];
  private nextSeq: number;

  constructor(snapshot?: OutboxSnapshot) {
    this.commands = snapshot ? [...snapshot.commands] : [];
    this.nextSeq = snapshot?.nextSeq ?? 1;
  }

  /** Queue a command, assigning the next `terminal_seq`. */
  enqueue(input: Omit<Command, "terminalSeq">): Command {
    const command: Command = { ...input, terminalSeq: this.nextSeq };
    this.nextSeq += 1;
    this.commands.push(command);
    return command;
  }

  /** The oldest commands within the batch size limits, in seq order. */
  peekBatch(maxCommands = MAX_BATCH_COMMANDS, maxBytes = MAX_BATCH_BYTES): Command[] {
    const batch: Command[] = [];
    let bytes = 0;
    for (const command of this.commands) {
      if (batch.length >= maxCommands) break;
      const size = byteLength(command);
      // Always include at least one command even if it alone exceeds the budget,
      // otherwise an oversized command would wedge the queue forever.
      if (batch.length > 0 && bytes + size > maxBytes) break;
      batch.push(command);
      bytes += size;
    }
    return batch;
  }

  /**
   * Remove commands the server acknowledged. Every push result — applied,
   * duplicate, quarantined or held — is a confirmed receipt, so the command
   * leaves the outbox; the server owns its fate from here (sync-protocol §5).
   */
  acknowledge(results: readonly PushResult[]): void {
    const acked = new Set(results.map((r) => r.commandId));
    if (acked.size === 0) return;
    this.commands = this.commands.filter((c) => !acked.has(c.commandId));
  }

  get pending(): readonly Command[] {
    return this.commands;
  }

  get unsyncedCount(): number {
    return this.commands.length;
  }

  /** ISO timestamp of the oldest unsynced command, or undefined when empty. */
  get oldestOccurredAt(): string | undefined {
    if (this.commands.length === 0) return undefined;
    let oldest = this.commands[0]?.occurredAt;
    for (const c of this.commands) if (c.occurredAt < (oldest ?? "")) oldest = c.occurredAt;
    return oldest;
  }

  snapshot(): OutboxSnapshot {
    return { nextSeq: this.nextSeq, commands: [...this.commands] };
  }
}
