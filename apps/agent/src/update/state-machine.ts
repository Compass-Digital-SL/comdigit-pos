/**
 * Per-customer update state machine (ADR-0004 §Update sequence).
 *
 * This module is pure control flow: every side effect is injected through the
 * `UpdateEffects` interface, so the rollback behaviour can be tested exhaustively
 * without Docker, Postgres or the network. The command layer (`commands/update.ts`)
 * supplies the real effects.
 *
 * Sequence, inside the customer's maintenance window:
 *   backup → load images → migrate (expand) → swap container → health check → done
 *
 * Failure handling, grounded in "migrations are expand/contract" (ADR-0015), so
 * the previous image always runs against the newer schema:
 *   - backup / load fail  → nothing changed yet          → `aborted` (safe)
 *   - migrate fails       → schema may be half-applied    → restore DB → `rolled-back`
 *   - swap / health fail  → schema is expand-safe for N-1 → restore container → `rolled-back`
 * If a compensating action itself throws, the outcome is `rollback-failed`:
 * the instance needs an operator, and the agent reports it loudly.
 */

/** A handle to the pre-update backup, passed to `restoreDatabase` on rollback. */
export type BackupRef = { readonly id: string };

export type UpdateStep = "backup" | "load" | "migrate" | "swap" | "health";

export interface UpdateEffects {
  /** Take a pre-update backup of the customer's DB. Must complete before any change. */
  backup(): Promise<BackupRef>;
  /** Load images by digest from the verified bundle; verify loaded id == manifest digest. */
  loadImages(): Promise<void>;
  /** Run expand migrations against the customer's DB. */
  migrate(): Promise<void>;
  /** Start the new container and stop the old one. */
  swapContainer(): Promise<void>;
  /** Probe the new container's `/health`; throw if it is not healthy. */
  healthCheck(): Promise<void>;
  /** Compensation: bring the previous image back into service. */
  restoreContainer(): Promise<void>;
  /** Compensation: restore the DB from the pre-update backup. */
  restoreDatabase(ref: BackupRef): Promise<void>;
}

export type UpdateOutcome = "updated" | "aborted" | "rolled-back" | "rollback-failed";

export interface UpdateResult {
  outcome: UpdateOutcome;
  /** Steps that completed successfully, in order. */
  completed: UpdateStep[];
  /** The step that failed, if any. */
  failedStep?: UpdateStep;
  /** The compensations that ran, in order. */
  compensations: Array<"restoreDatabase" | "restoreContainer">;
  /** Human-readable failure reason, if any. */
  error?: string;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Run one customer's update. Never throws: the outcome is always returned so the
 * caller can record it and move to the next customer.
 */
export async function runUpdate(effects: UpdateEffects): Promise<UpdateResult> {
  const completed: UpdateStep[] = [];
  const compensations: UpdateResult["compensations"] = [];
  let backupRef: BackupRef | undefined;

  const fail = async (step: UpdateStep, err: unknown): Promise<UpdateResult> => {
    const error = messageOf(err);

    // `backup` and `load` run before any change to the DB or containers, so a
    // failure there leaves the instance exactly as it was: abort, nothing to undo.
    if (step === "backup" || step === "load") {
      return { outcome: "aborted", completed, failedStep: step, compensations, error };
    }

    try {
      // `swap`/`health`: the (expand-only) migration already applied and is safe
      // for the previous image, so the compensation is to bring that image back —
      // whether the swap half-completed or the new image came up unhealthy.
      if (step === "swap" || step === "health") {
        await effects.restoreContainer();
        compensations.push("restoreContainer");
      }
      // `migrate`: the schema may be half-applied, so restore the DB from the
      // pre-update backup. No container was swapped, so the old image keeps serving.
      if (step === "migrate" && backupRef) {
        await effects.restoreDatabase(backupRef);
        compensations.push("restoreDatabase");
      }
    } catch (rollbackErr) {
      return {
        outcome: "rollback-failed",
        completed,
        failedStep: step,
        compensations,
        error: `${step} failed (${error}); rollback also failed: ${messageOf(rollbackErr)}`,
      };
    }

    return { outcome: "rolled-back", completed, failedStep: step, compensations, error };
  };

  try {
    backupRef = await effects.backup();
    completed.push("backup");
  } catch (err) {
    return fail("backup", err);
  }

  try {
    await effects.loadImages();
    completed.push("load");
  } catch (err) {
    return fail("load", err);
  }

  try {
    await effects.migrate();
    completed.push("migrate");
  } catch (err) {
    return fail("migrate", err);
  }

  try {
    await effects.swapContainer();
    completed.push("swap");
  } catch (err) {
    return fail("swap", err);
  }

  try {
    await effects.healthCheck();
    completed.push("health");
  } catch (err) {
    return fail("health", err);
  }

  return { outcome: "updated", completed, compensations };
}
