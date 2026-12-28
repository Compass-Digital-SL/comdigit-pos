/**
 * Sync client types (T21) — the terminal half of the protocol defined
 * normatively in `docs/architecture/sync-protocol.md` (ADR-0007). The server
 * half is T20. These types describe what the terminal sends and receives; the
 * HTTP details sit behind {@link SyncTransport} so the client state machine is
 * pure and testable with a fake transport.
 */

/** Pull scopes (sync-protocol §4). `promotions` is recognised but empty in R1. */
export type SyncScope =
  | "catalog"
  | "prices"
  | "stock"
  | "customers"
  | "staff"
  | "settings"
  | "promotions";

export const SYNC_SCOPES: readonly SyncScope[] = [
  "catalog",
  "prices",
  "stock",
  "customers",
  "staff",
  "settings",
  "promotions",
];

/** Per-scope cursor: the max `row_version` the terminal has applied. */
export type Cursors = Partial<Record<SyncScope, number>>;

/** A command queued for push (sync-protocol §2/§5). */
export interface Command {
  readonly commandId: string; // UUIDv7
  readonly terminalSeq: number; // monotonic per terminal
  readonly type: string; // e.g. "sale.complete"
  readonly occurredAt: string; // ISO 8601, from the open shift's business date
  readonly payload: unknown;
}

export type PushStatus = "applied" | "duplicate" | "quarantined" | "held";

export interface PushResult {
  readonly commandId: string;
  readonly status: PushStatus;
  readonly serverRef?: string;
  readonly flags?: readonly string[];
}

export interface PushResponse {
  readonly results: readonly PushResult[];
  readonly nextExpectedSeq: number;
}

/** A page of deltas for one scope (sync-protocol §4). */
export interface PullPage {
  readonly scope: SyncScope;
  readonly rows: readonly unknown[]; // opaque to the client; the driver applies them
  /** Max `row_version` in this page; becomes the new cursor after commit. */
  readonly cursor: number;
  /** True when more pages remain for this scope. */
  readonly hasMore: boolean;
}

/** A snapshot page for the initial full load (sync-protocol §3). */
export interface SnapshotPage {
  readonly scope: SyncScope;
  readonly rows: readonly unknown[];
  readonly asOf: number; // cursor to adopt once the snapshot is fully applied
  readonly hasMore: boolean;
}

export interface EnrolRequest {
  readonly pairingCode: string;
  readonly devicePublicKey: string;
}

export interface DeviceCredential {
  readonly terminalId: string;
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Protocol version the server assigned this terminal. */
  readonly protocol: number;
}

export interface EnrolResponse {
  readonly credential: DeviceCredential;
  /** Scopes this terminal should load, from its location/module config. */
  readonly scopes: readonly SyncScope[];
}

export interface HealthReport {
  readonly terminalId: string;
  readonly appVersion: string;
  readonly protocol: number;
  readonly unsyncedCount: number;
  readonly unsyncedOldestAt?: string;
  readonly lastSelfCheckAt?: string;
  readonly clockOffsetMs: number;
  readonly storageFreeBytes?: number;
}

/** Device profile, settings, keymap and feature registry (sync-protocol §3 `/config`). */
export interface DeviceConfig {
  readonly keymap: Readonly<Record<string, string>>; // actionId -> binding override
  readonly features: readonly string[];
  readonly settings: Readonly<Record<string, unknown>>;
}

/**
 * The transport the client drives. Each method maps to one endpoint
 * (sync-protocol §3). A non-2xx response is thrown as {@link SyncHttpError}.
 */
export interface SyncTransport {
  /** Set the bearer access token used by subsequent authed calls. */
  setAccessToken(token: string | undefined): void;
  enrol(req: EnrolRequest): Promise<EnrolResponse>;
  /** Rotate the access token using the refresh token. */
  refresh(refreshToken: string): Promise<Pick<DeviceCredential, "accessToken" | "refreshToken">>;
  snapshot(scope: SyncScope, page: number): Promise<SnapshotPage>;
  pull(scope: SyncScope, cursor: number, limit: number): Promise<PullPage>;
  push(commands: readonly Command[]): Promise<PushResponse>;
  health(report: HealthReport): Promise<void>;
  config(): Promise<DeviceConfig>;
}

export class SyncHttpError extends Error {
  constructor(
    readonly status: number,
    message?: string,
  ) {
    super(message ?? `Sync HTTP ${status}`);
    this.name = "SyncHttpError";
  }
}

/** Thrown to the host when the server revokes this terminal (410). */
export class TerminalRevokedError extends Error {
  constructor() {
    super("Terminal revoked by server (410); local data must be wiped.");
    this.name = "TerminalRevokedError";
  }
}

/** Thrown/flagged when the server requires a client upgrade (426). */
export class UpgradeRequiredError extends Error {
  constructor() {
    super("Protocol upgrade required (426); keep selling offline until updated.");
    this.name = "UpgradeRequiredError";
  }
}
