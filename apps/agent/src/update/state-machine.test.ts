import { describe, expect, it } from "vitest";
import { type BackupRef, runUpdate, type UpdateEffects, type UpdateStep } from "./state-machine.js";

interface Recorder {
  calls: string[];
  effects: UpdateEffects;
}

/** Fake effects that record each call and can be told to throw at chosen steps. */
function recorder(
  failAt: Partial<Record<UpdateStep | "restoreContainer" | "restoreDatabase", boolean>> = {},
): Recorder {
  const calls: string[] = [];
  const ref: BackupRef = { id: "backup-1" };
  const step = (name: keyof typeof failAt, ret?: unknown) => async () => {
    calls.push(name);
    if (failAt[name]) throw new Error(`${name} boom`);
    return ret;
  };
  return {
    calls,
    effects: {
      backup: step("backup", ref) as () => Promise<BackupRef>,
      loadImages: step("load") as () => Promise<void>,
      migrate: step("migrate") as () => Promise<void>,
      swapContainer: step("swap") as () => Promise<void>,
      healthCheck: step("health") as () => Promise<void>,
      restoreContainer: step("restoreContainer") as () => Promise<void>,
      restoreDatabase: step("restoreDatabase") as () => Promise<void>,
    },
  };
}

describe("runUpdate — happy path", () => {
  it("completes every step in order and reports updated", async () => {
    const r = recorder();
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("updated");
    expect(result.completed).toEqual(["backup", "load", "migrate", "swap", "health"]);
    expect(result.compensations).toEqual([]);
    expect(r.calls).toEqual(["backup", "load", "migrate", "swap", "health"]);
  });
});

describe("runUpdate — failures before any change abort without rollback", () => {
  it("aborts when the backup fails (nothing changed)", async () => {
    const r = recorder({ backup: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("aborted");
    expect(result.failedStep).toBe("backup");
    expect(result.compensations).toEqual([]);
    expect(r.calls).toEqual(["backup"]);
  });

  it("aborts when image load fails (migrate/swap never ran)", async () => {
    const r = recorder({ load: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("aborted");
    expect(result.failedStep).toBe("load");
    expect(result.compensations).toEqual([]);
  });
});

describe("runUpdate — migrate failure restores the database", () => {
  it("restores the DB (schema may be half-applied) and rolls back", async () => {
    const r = recorder({ migrate: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("rolled-back");
    expect(result.failedStep).toBe("migrate");
    // No container swap happened, so only the DB is restored.
    expect(result.compensations).toEqual(["restoreDatabase"]);
    expect(r.calls).toContain("restoreDatabase");
    expect(r.calls).not.toContain("restoreContainer");
  });
});

describe("runUpdate — swap/health failure restores the container only", () => {
  it("restores the previous container on swap failure (expand migration is kept)", async () => {
    const r = recorder({ swap: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("rolled-back");
    expect(result.failedStep).toBe("swap");
    // A half-completed swap: bring the previous image back. The expand migration
    // is safe for it, so the DB is left in place.
    expect(result.compensations).toEqual(["restoreContainer"]);
    expect(r.calls).not.toContain("restoreDatabase");
  });

  it("restores the previous container on health-check failure", async () => {
    const r = recorder({ health: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("rolled-back");
    expect(result.failedStep).toBe("health");
    expect(result.compensations).toEqual(["restoreContainer"]);
    expect(result.completed).toEqual(["backup", "load", "migrate", "swap"]);
  });
});

describe("runUpdate — a failing compensation surfaces loudly", () => {
  it("reports rollback-failed when the container restore also fails", async () => {
    const r = recorder({ health: true, restoreContainer: true });
    const result = await runUpdate(r.effects);
    expect(result.outcome).toBe("rollback-failed");
    expect(result.error).toMatch(/health failed/);
    expect(result.error).toMatch(/rollback also failed/);
  });
});
