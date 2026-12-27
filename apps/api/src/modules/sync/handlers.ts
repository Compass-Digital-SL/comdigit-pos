import type { TenantTx } from "../../db.js";
import { QuarantineError } from "./errors.js";

/**
 * The command handler registry (T20, sync-protocol §5). Each command `type`
 * registers a handler; the push processor looks one up per command and either
 * applies it or (if the handler throws {@link QuarantineError}, or no handler is
 * registered) quarantines it. This task ships the framework plus the handlers
 * whose data model exists now:
 *
 *  - `customer.upsert` and `shift.*` are registered as **stubs** — they record
 *    the command idempotently and flag that the side-effecting handler lands with
 *    its owning task (customers → T31, shifts/cash → T25). Registering them now
 *    means a terminal's push of these types is accepted and deduplicated rather
 *    than quarantined; the real handler replaces the stub in place.
 *  - Sales/returns/credit/loyalty/rx/override handlers (T23–T25, T31, T32, T34)
 *    register later. Until then those types quarantine with `unknown command
 *    type`, which is the correct, non-lossy behaviour (C13).
 */

/** What a handler is given: the request tx (RLS-scoped) and tenant. */
export interface HandlerCtx {
  tx: TenantTx;
  tenantId: string;
  /** The staff user, when the command was applied via a back-office replay. */
  userId?: string | undefined;
}

/** The command a handler processes (payload already JSON-parsed). */
export interface HandlerCommand {
  commandId: string;
  terminalId: string;
  terminalSeq: number;
  type: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

/** A handler's outcome. Throw {@link QuarantineError} to park the command. */
export interface HandlerResult {
  /** What the handler created (e.g. a sale id), echoed back to the terminal. */
  serverRef?: string | null;
  /** Non-fatal annotations added to the command (possible_duplicate, …). */
  flags?: string[];
}

export type CommandHandler = (ctx: HandlerCtx, cmd: HandlerCommand) => Promise<HandlerResult>;

/** A registry of command handlers. One default instance backs the live server. */
export class HandlerRegistry {
  private readonly handlers = new Map<string, CommandHandler>();

  register(type: string, handler: CommandHandler): this {
    this.handlers.set(type, handler);
    return this;
  }

  unregister(type: string): void {
    this.handlers.delete(type);
  }

  get(type: string): CommandHandler | undefined {
    return this.handlers.get(type);
  }

  has(type: string): boolean {
    return this.handlers.has(type);
  }
}

/**
 * A stub handler: records the command (idempotency + dedup still apply) without a
 * side effect, flagging which task owns the real handler. Replace in place when
 * that task lands.
 */
function stub(owner: string): CommandHandler {
  return async () => ({ serverRef: null, flags: [`handler_pending:${owner}`] });
}

/** Seed a registry with the R1 handlers that exist at this task's stage. */
export function registerDefaultHandlers(registry: HandlerRegistry): HandlerRegistry {
  // Customer upsert (C7 automatic merge) lands with the customers table in T31;
  // registered as a stub so terminals can push it today without quarantine.
  registry.register("customer.upsert", stub("t31-customers"));
  // Shift lifecycle lands with T25 (shifts, cash & card reconciliation).
  registry.register("shift.open", stub("t25-shifts"));
  registry.register("shift.cash_movement", stub("t25-shifts"));
  registry.register("shift.close", stub("t25-shifts"));
  return registry;
}

/** The process-wide registry used by the live push route. */
export const defaultRegistry: HandlerRegistry = registerDefaultHandlers(new HandlerRegistry());

export type { TenantTx };
export { QuarantineError };
