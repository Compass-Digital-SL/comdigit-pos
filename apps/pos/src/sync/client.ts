/**
 * Sync client state machine (T21, sync-protocol §2–§7).
 *
 * Drives enrolment, snapshot load, delta pull, command push, health reports and
 * `/config`, over an injected {@link SyncTransport}. All storage effects go
 * through injected callbacks (the driver seam), so the machine is pure control
 * flow and fully testable with a fake transport and in-memory callbacks.
 *
 * Protocol edges handled here:
 *   - **401** → rotate the access token once and retry.
 *   - **410** → revoked: attempt one final push, then wipe local data.
 *   - **426** → upgrade required: stay sellable offline; stop syncing until updated.
 *   - network failure → go offline and back off (caller schedules the retry).
 */

import { Backoff, type BackoffConfig } from "./backoff.js";
import type { Outbox } from "./outbox.js";
import {
  type Command,
  type Cursors,
  type DeviceConfig,
  type DeviceCredential,
  type HealthReport,
  type PushResult,
  SyncHttpError,
  type SyncScope,
  type SyncTransport,
  TerminalRevokedError,
  UpgradeRequiredError,
} from "./types.js";

export type SyncPhase =
  | "unenrolled"
  | "idle"
  | "syncing"
  | "offline"
  | "upgrade-required"
  | "revoked";

export interface SyncStatus {
  readonly phase: SyncPhase;
  readonly online: boolean;
  readonly unsyncedCount: number;
  /** Age of the oldest unsynced command (ms), or undefined when the outbox is empty. */
  readonly unsyncedAgeMs: number | undefined;
  readonly lastError: string | undefined;
}

export interface SyncClientDeps {
  readonly transport: SyncTransport;
  readonly outbox: Outbox;
  readonly appVersion: string;
  /** Epoch-ms clock (injectable for tests). */
  readonly now: () => number;
  /** Pull page size. */
  readonly pullLimit?: number;
  readonly backoff?: BackoffConfig;
  /** Apply a page of delta rows for a scope in one local transaction. */
  readonly applyPull: (scope: SyncScope, rows: readonly unknown[]) => Promise<void>;
  /** Apply a page of snapshot rows for a scope. */
  readonly applySnapshot: (scope: SyncScope, rows: readonly unknown[]) => Promise<void>;
  /** Persist the advanced cursor for a scope (after the page commits). */
  readonly persistCursor: (scope: SyncScope, cursor: number) => void | Promise<void>;
  /** Persist a new/rotated device credential. */
  readonly persistCredential: (credential: DeviceCredential) => void | Promise<void>;
  /** Delete the local DB and journal after a 410 revoke. */
  readonly wipeLocalData: () => Promise<void>;
  /** Server clock offset estimate (ms), for the health report. */
  readonly clockOffsetMs?: () => number;
}

export class SyncClient {
  private phase: SyncPhase = "unenrolled";
  private online = true;
  private lastError: string | undefined;
  private credential: DeviceCredential | undefined;
  private scopes: readonly SyncScope[] = [];
  private cursors: Cursors = {};
  private readonly backoff: Backoff;
  private readonly pullLimit: number;

  constructor(private readonly deps: SyncClientDeps) {
    this.backoff = new Backoff(deps.backoff);
    this.pullLimit = deps.pullLimit ?? 500;
  }

  /** Restore a previously-enrolled terminal from persisted state. */
  restore(credential: DeviceCredential, scopes: readonly SyncScope[], cursors: Cursors): void {
    this.credential = credential;
    this.scopes = scopes;
    this.cursors = { ...cursors };
    this.deps.transport.setAccessToken(credential.accessToken);
    this.phase = "idle";
  }

  status(): SyncStatus {
    const oldest = this.deps.outbox.oldestOccurredAt;
    const ageMs = oldest ? Math.max(0, this.deps.now() - Date.parse(oldest)) : undefined;
    return {
      phase: this.phase,
      online: this.online,
      unsyncedCount: this.deps.outbox.unsyncedCount,
      unsyncedAgeMs: ageMs,
      lastError: this.lastError,
    };
  }

  get isEnrolled(): boolean {
    return this.credential !== undefined;
  }

  /** Enrol with a pairing code + the device public key (sync-protocol §2). */
  async enrol(pairingCode: string, devicePublicKey: string): Promise<void> {
    const res = await this.deps.transport.enrol({ pairingCode, devicePublicKey });
    this.credential = res.credential;
    this.scopes = res.scopes;
    this.deps.transport.setAccessToken(res.credential.accessToken);
    await this.deps.persistCredential(res.credential);
    this.phase = "idle";
    this.online = true;
    this.lastError = undefined;
  }

  /** Initial full load. Applies all pages per scope, then adopts the `as_of` cursor. */
  async loadSnapshot(): Promise<void> {
    this.requireEnrolled();
    await this.guard(async () => {
      this.phase = "syncing";
      for (const scope of this.scopes) {
        let page = 0;
        let asOf = this.cursors[scope] ?? 0;
        for (;;) {
          const snap = await this.deps.transport.snapshot(scope, page);
          await this.deps.applySnapshot(scope, snap.rows);
          asOf = snap.asOf;
          if (!snap.hasMore) break;
          page += 1;
        }
        this.cursors[scope] = asOf;
        await this.deps.persistCursor(scope, asOf);
      }
      this.phase = "idle";
    });
  }

  /** Pull and apply deltas for every scope, advancing cursors after each page commits. */
  async pullOnce(): Promise<void> {
    this.requireEnrolled();
    await this.guard(async () => {
      this.phase = "syncing";
      for (const scope of this.scopes) {
        for (;;) {
          const cursor = this.cursors[scope] ?? 0;
          const pageData = await this.deps.transport.pull(scope, cursor, this.pullLimit);
          await this.deps.applyPull(scope, pageData.rows);
          this.cursors[scope] = pageData.cursor;
          await this.deps.persistCursor(scope, pageData.cursor);
          if (!pageData.hasMore) break;
        }
      }
      this.phase = "idle";
    });
  }

  /** Push every pending command in batches; returns the collected server flags. */
  async pushOnce(): Promise<readonly PushResult[]> {
    this.requireEnrolled();
    const all: PushResult[] = [];
    await this.guard(async () => {
      this.phase = "syncing";
      for (;;) {
        const batch = this.deps.outbox.peekBatch();
        if (batch.length === 0) break;
        const res = await this.deps.transport.push(batch);
        this.deps.outbox.acknowledge(res.results);
        all.push(...res.results);
        // Stop if the server acknowledged nothing (avoids a tight loop on a
        // server that keeps holding the same batch).
        if (res.results.length === 0) break;
      }
      this.phase = "idle";
    });
    return all;
  }

  /** Report terminal health (sync-protocol §3 `/health`). */
  async sendHealth(lastSelfCheckAt?: string): Promise<void> {
    this.requireEnrolled();
    const credential = this.credential as DeviceCredential;
    const report: HealthReport = {
      terminalId: credential.terminalId,
      appVersion: this.deps.appVersion,
      protocol: credential.protocol,
      unsyncedCount: this.deps.outbox.unsyncedCount,
      ...(this.deps.outbox.oldestOccurredAt !== undefined
        ? { unsyncedOldestAt: this.deps.outbox.oldestOccurredAt }
        : {}),
      ...(lastSelfCheckAt !== undefined ? { lastSelfCheckAt } : {}),
      clockOffsetMs: this.deps.clockOffsetMs?.() ?? 0,
    };
    await this.guard(() => this.deps.transport.health(report));
  }

  async fetchConfig(): Promise<DeviceConfig> {
    this.requireEnrolled();
    return this.deps.transport.config();
  }

  /**
   * One periodic sync step: push, then pull, then (optionally) health. Returns a
   * backoff delay (ms) when it ended offline, or 0 on success. No-op while
   * revoked or awaiting an upgrade.
   */
  async tick(opts: { health?: boolean; lastSelfCheckAt?: string } = {}): Promise<number> {
    if (this.phase === "revoked" || this.phase === "upgrade-required") return 0;
    const before = this.backoff.failures;
    await this.pushOnce();
    if (this.online) await this.pullOnce();
    if (this.online && opts.health) await this.sendHealth(opts.lastSelfCheckAt);
    if (!this.online) return this.backoff.nextDelay();
    if (before > 0) this.backoff.reset();
    return 0;
  }

  // --- internals ---

  private requireEnrolled(): void {
    if (!this.credential) throw new Error("Sync client is not enrolled.");
  }

  /** Run an authed operation, mapping protocol edges. Retries once after 401. */
  private async guard(fn: () => Promise<unknown>, retriedAuth = false): Promise<void> {
    try {
      await fn();
      this.online = true;
      this.lastError = undefined;
      this.backoff.reset();
    } catch (err) {
      if (err instanceof SyncHttpError) {
        if (err.status === 401 && !retriedAuth) {
          await this.rotateToken();
          // Route the retry back through the same edge handling, so a 410/426
          // or a network failure on the retry is mapped (a 401→410 must still
          // wipe). `retriedAuth` stops an endless loop on a persistent 401.
          await this.guard(fn, true);
          return;
        }
        if (err.status === 410) {
          await this.handleRevocation();
          throw new TerminalRevokedError();
        }
        if (err.status === 426) {
          this.phase = "upgrade-required";
          this.lastError = "upgrade-required";
          throw new UpgradeRequiredError();
        }
        // Other HTTP errors: surface but stay online (server reachable).
        this.phase = "idle";
        this.lastError = err.message;
        throw err;
      }
      // Network/transport failure: go offline and let the caller back off.
      this.online = false;
      this.phase = "offline";
      this.lastError = err instanceof Error ? err.message : String(err);
    }
  }

  private async rotateToken(): Promise<void> {
    const credential = this.credential;
    if (!credential) throw new Error("Cannot rotate token before enrolment.");
    const rotated = await this.deps.transport.refresh(credential.refreshToken);
    const next: DeviceCredential = { ...credential, ...rotated };
    this.credential = next;
    this.deps.transport.setAccessToken(next.accessToken);
    await this.deps.persistCredential(next);
  }

  /** 410: attempt one final best-effort push, then wipe local data. */
  private async handleRevocation(): Promise<void> {
    this.phase = "revoked";
    try {
      const batch = this.deps.outbox.peekBatch();
      if (batch.length > 0) {
        const res = await this.deps.transport.push(batch);
        this.deps.outbox.acknowledge(res.results);
      }
    } catch {
      // The server may refuse the final push; wipe regardless (sync-protocol §2.4).
    }
    await this.deps.wipeLocalData();
  }
}

export type { Command };
