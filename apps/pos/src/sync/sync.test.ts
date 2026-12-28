import { beforeEach, describe, expect, it, vi } from "vitest";
import { Backoff } from "./backoff.js";
import { SyncClient, type SyncClientDeps } from "./client.js";
import { Outbox } from "./outbox.js";
import {
  type Command,
  type DeviceConfig,
  type EnrolRequest,
  type EnrolResponse,
  type HealthReport,
  type PullPage,
  type PushResponse,
  type SnapshotPage,
  SyncHttpError,
  type SyncScope,
  type SyncTransport,
  TerminalRevokedError,
  UpgradeRequiredError,
} from "./types.js";

/** Scriptable in-memory transport. */
class FakeTransport implements SyncTransport {
  accessToken: string | undefined;
  enrolResponse: EnrolResponse = {
    credential: { terminalId: "t1", accessToken: "a0", refreshToken: "r0", protocol: 1 },
    scopes: ["catalog", "prices"],
  };
  pullPages = new Map<SyncScope, PullPage[]>();
  snapshotPages = new Map<SyncScope, SnapshotPage[]>();
  pushResponses: PushResponse[] = [];
  pushCalls: Command[][] = [];
  healthCalls: HealthReport[] = [];
  /** Queue of errors to throw on the next call to the named method. */
  throwOnce = new Map<keyof SyncTransport, SyncHttpError | Error>();

  private maybeThrow(method: keyof SyncTransport): void {
    const err = this.throwOnce.get(method);
    if (err) {
      this.throwOnce.delete(method);
      throw err;
    }
  }

  setAccessToken(token: string | undefined): void {
    this.accessToken = token;
  }
  async enrol(_req: EnrolRequest): Promise<EnrolResponse> {
    this.maybeThrow("enrol");
    return this.enrolResponse;
  }
  async refresh(_r: string): Promise<{ accessToken: string; refreshToken: string }> {
    this.maybeThrow("refresh");
    return { accessToken: "a1", refreshToken: "r1" };
  }
  async snapshot(scope: SyncScope, page: number): Promise<SnapshotPage> {
    this.maybeThrow("snapshot");
    const pages = this.snapshotPages.get(scope) ?? [];
    return pages[page] ?? { scope, rows: [], asOf: 0, hasMore: false };
  }
  async pull(scope: SyncScope, cursor: number, _limit: number): Promise<PullPage> {
    this.maybeThrow("pull");
    const pages = this.pullPages.get(scope) ?? [];
    const next = pages.find((p) => p.cursor > cursor);
    return next ?? { scope, rows: [], cursor, hasMore: false };
  }
  async push(commands: readonly Command[]): Promise<PushResponse> {
    this.maybeThrow("push");
    this.pushCalls.push([...commands]);
    const scripted = this.pushResponses.shift();
    if (scripted) return scripted;
    return {
      results: commands.map((c) => ({ commandId: c.commandId, status: "applied" as const })),
      nextExpectedSeq: (commands.at(-1)?.terminalSeq ?? 0) + 1,
    };
  }
  async health(report: HealthReport): Promise<void> {
    this.maybeThrow("health");
    this.healthCalls.push(report);
  }
  async config(): Promise<DeviceConfig> {
    this.maybeThrow("config");
    return { keymap: {}, features: [], settings: {} };
  }
}

function makeClient(transport: FakeTransport, outbox: Outbox, now = () => 1_000) {
  const applied: Array<{ scope: SyncScope; rows: readonly unknown[] }> = [];
  const cursors: Array<{ scope: SyncScope; cursor: number }> = [];
  const wipe = vi.fn(async () => {});
  const persistCredential = vi.fn();
  const deps: SyncClientDeps = {
    transport,
    outbox,
    appVersion: "0.4.0",
    now,
    backoff: { baseMs: 10, maxMs: 100, jitter: () => 0.5 },
    applyPull: async (scope, rows) => void applied.push({ scope, rows }),
    applySnapshot: async (scope, rows) => void applied.push({ scope, rows }),
    persistCursor: (scope, cursor) => void cursors.push({ scope, cursor }),
    persistCredential,
    wipeLocalData: wipe,
  };
  return { client: new SyncClient(deps), applied, cursors, wipe, persistCredential };
}

function enqueueSale(outbox: Outbox, id: string, occurredAt = "2026-12-28T00:00:00.000Z") {
  outbox.enqueue({ commandId: id, type: "sale.complete", occurredAt, payload: { id } });
}

describe("enrolment", () => {
  it("stores the credential, sets the token and goes idle", async () => {
    const t = new FakeTransport();
    const { client, persistCredential } = makeClient(t, new Outbox());
    await client.enrol("ABCD1234", "pubkey");
    expect(client.isEnrolled).toBe(true);
    expect(t.accessToken).toBe("a0");
    expect(persistCredential).toHaveBeenCalledOnce();
    expect(client.status().phase).toBe("idle");
  });
});

describe("snapshot and pull", () => {
  it("applies all snapshot pages and adopts the as_of cursor", async () => {
    const t = new FakeTransport();
    t.snapshotPages.set("catalog", [
      { scope: "catalog", rows: [1, 2], asOf: 10, hasMore: true },
      { scope: "catalog", rows: [3], asOf: 20, hasMore: false },
    ]);
    t.enrolResponse = { ...t.enrolResponse, scopes: ["catalog"] };
    const { client, applied, cursors } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    await client.loadSnapshot();
    expect(applied.flatMap((a) => a.rows)).toEqual([1, 2, 3]);
    expect(cursors.at(-1)).toEqual({ scope: "catalog", cursor: 20 });
  });

  it("pulls pages and advances the cursor after each commit", async () => {
    const t = new FakeTransport();
    t.enrolResponse = { ...t.enrolResponse, scopes: ["prices"] };
    t.pullPages.set("prices", [
      { scope: "prices", rows: ["p1"], cursor: 5, hasMore: true },
      { scope: "prices", rows: ["p2"], cursor: 9, hasMore: false },
    ]);
    const { client, cursors } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    await client.pullOnce();
    expect(cursors).toEqual([
      { scope: "prices", cursor: 5 },
      { scope: "prices", cursor: 9 },
    ]);
  });
});

describe("push", () => {
  it("drains the outbox and surfaces flags", async () => {
    const t = new FakeTransport();
    const outbox = new Outbox();
    enqueueSale(outbox, "c1");
    enqueueSale(outbox, "c2");
    t.pushResponses = [
      {
        results: [
          { commandId: "c1", status: "applied" },
          { commandId: "c2", status: "quarantined", flags: ["unknown_product"] },
        ],
        nextExpectedSeq: 3,
      },
    ];
    const { client } = makeClient(t, outbox);
    await client.enrol("c", "k");
    const results = await client.pushOnce();
    expect(outbox.unsyncedCount).toBe(0);
    expect(results.find((r) => r.commandId === "c2")?.status).toBe("quarantined");
  });
});

describe("token rotation (401)", () => {
  it("refreshes once and retries the call", async () => {
    const t = new FakeTransport();
    t.enrolResponse = { ...t.enrolResponse, scopes: ["catalog"] };
    const { client, persistCredential } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    t.throwOnce.set("pull", new SyncHttpError(401));
    await client.pullOnce();
    expect(t.accessToken).toBe("a1"); // rotated
    expect(persistCredential).toHaveBeenCalledTimes(2); // enrol + rotate
  });

  it("maps a 410 that arrives on the post-401 retry (still wipes)", async () => {
    const t = new FakeTransport();
    t.enrolResponse = { ...t.enrolResponse, scopes: ["catalog"] };
    const { client, wipe } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    // First pull 401 -> rotate -> retry pull 410 -> revoke + wipe.
    t.throwOnce.set("pull", new SyncHttpError(401));
    const original = t.pull.bind(t);
    let calls = 0;
    t.pull = async (scope, cursor, limit) => {
      calls += 1;
      if (calls === 2) throw new SyncHttpError(410);
      return original(scope, cursor, limit);
    };
    await expect(client.pullOnce()).rejects.toBeInstanceOf(TerminalRevokedError);
    expect(wipe).toHaveBeenCalledOnce();
    expect(client.status().phase).toBe("revoked");
  });
});

describe("revocation (410)", () => {
  it("attempts a final push then wipes and throws", async () => {
    const t = new FakeTransport();
    const outbox = new Outbox();
    enqueueSale(outbox, "c1");
    const { client, wipe } = makeClient(t, outbox);
    await client.enrol("c", "k");
    t.throwOnce.set("pull", new SyncHttpError(410));
    await expect(client.pullOnce()).rejects.toBeInstanceOf(TerminalRevokedError);
    expect(t.pushCalls.length).toBe(1); // final push attempted
    expect(wipe).toHaveBeenCalledOnce();
    expect(client.status().phase).toBe("revoked");
  });
});

describe("upgrade required (426)", () => {
  it("enters upgrade-required and tick becomes a no-op", async () => {
    const t = new FakeTransport();
    t.enrolResponse = { ...t.enrolResponse, scopes: ["catalog"] };
    const { client } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    t.throwOnce.set("pull", new SyncHttpError(426));
    await expect(client.pullOnce()).rejects.toBeInstanceOf(UpgradeRequiredError);
    expect(client.status().phase).toBe("upgrade-required");
    expect(await client.tick()).toBe(0); // no-op while awaiting upgrade
    expect(t.pushCalls.length).toBe(0);
  });
});

describe("offline + backoff", () => {
  it("goes offline on a network error and returns a backoff delay", async () => {
    const t = new FakeTransport();
    t.enrolResponse = { ...t.enrolResponse, scopes: ["catalog"] };
    const { client } = makeClient(t, new Outbox());
    await client.enrol("c", "k");
    t.throwOnce.set("pull", new Error("network down"));
    const delay = await client.tick();
    expect(client.status().online).toBe(false);
    expect(client.status().phase).toBe("offline");
    expect(delay).toBeGreaterThan(0);
  });
});

describe("status reporting", () => {
  let now: number;
  beforeEach(() => {
    now = 10_000;
  });
  it("reports unsynced count and age", async () => {
    const t = new FakeTransport();
    const outbox = new Outbox();
    enqueueSale(outbox, "c1", new Date(now - 5_000).toISOString());
    const { client } = makeClient(t, outbox, () => now);
    await client.enrol("c", "k");
    const status = client.status();
    expect(status.unsyncedCount).toBe(1);
    expect(status.unsyncedAgeMs).toBe(5_000);
  });
});

describe("backoff math", () => {
  it("grows exponentially, is capped, and resets", () => {
    const b = new Backoff({ baseMs: 100, maxMs: 300, jitter: () => 0.5 });
    expect(b.nextDelay()).toBe(50); // floor(0.5 * min(300, 100))
    expect(b.nextDelay()).toBe(100); // floor(0.5 * min(300, 200))
    expect(b.nextDelay()).toBe(150); // floor(0.5 * min(300, 400)=300)
    expect(b.failures).toBe(3);
    b.reset();
    expect(b.nextDelay()).toBe(50);
  });
});
