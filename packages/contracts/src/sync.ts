import { z } from "zod";

/**
 * Sync protocol DTOs (T20), shared by the API, the SDK and the POS client.
 * These are the wire contracts for docs/architecture/sync-protocol.md §3–§5:
 * enrolment and token rotation, snapshot/pull/push, command processing, health
 * and device config, plus the back-office quarantine and terminal-health views.
 *
 * Times are ISO strings on the wire. `terminalSeq`, `cursor` and `rowVersion`
 * are JSON numbers (safe integers); the server stores them as `bigint`. Command
 * payloads are opaque here and validated by each command handler server-side.
 */

const uuid = z.string().uuid();
const isoTime = z.string().datetime({ offset: true });
const seq = z.number().int().nonnegative();

// --- Protocol versioning (sync-protocol §3) ---------------------------------

/** The current protocol version the server speaks. */
export const CURRENT_PROTOCOL = 1;
/** The server serves N and N-1; anything older gets 426 Upgrade Required. */
export const MIN_PROTOCOL = CURRENT_PROTOCOL - 1;
/** True when the server will serve a client speaking `protocol`. */
export function isProtocolSupported(protocol: number): boolean {
  return Number.isInteger(protocol) && protocol >= MIN_PROTOCOL && protocol <= CURRENT_PROTOCOL;
}

// --- Enrolment & tokens (sync-protocol §2) ----------------------------------

/** A manager mints a pairing code for a terminal (back office / manager login). */
export const CreatePairingBody = z.object({ terminalId: uuid });
export type CreatePairingBody = z.infer<typeof CreatePairingBody>;

export const PairingResponse = z.object({
  terminalId: uuid,
  /** The 8-char code, shown to the manager once (stored hashed). */
  code: z.string().length(8),
  expiresAt: isoTime,
});
export type PairingResponse = z.infer<typeof PairingResponse>;

export const EnrolBody = z.object({
  pairingCode: z.string().length(8),
  /** Device enrolment public key (base64 SPKI). */
  publicKey: z.string().min(1).max(4096),
  deviceName: z.string().max(200).optional(),
  protocol: z.number().int(),
});
export type EnrolBody = z.infer<typeof EnrolBody>;

export const Credentials = z.object({
  accessToken: z.string(),
  accessTokenExpiresAt: isoTime,
  refreshToken: z.string(),
  refreshTokenExpiresAt: isoTime,
});
export type Credentials = z.infer<typeof Credentials>;

export const EnrolResponse = z.object({
  terminalId: uuid,
  protocol: z.number().int(),
  credentials: Credentials,
});
export type EnrolResponse = z.infer<typeof EnrolResponse>;

/** Rotate the access token with the current refresh token (rotates both). */
export const TokenBody = z.object({ refreshToken: z.string().min(1) });
export type TokenBody = z.infer<typeof TokenBody>;
export const TokenResponse = Credentials;
export type TokenResponse = z.infer<typeof TokenResponse>;

// --- Snapshot & pull (sync-protocol §4) -------------------------------------

export const SyncScope = z.enum([
  "catalog",
  "prices",
  "stock",
  "customers",
  "staff",
  "settings",
  "promotions",
]);
export type SyncScope = z.infer<typeof SyncScope>;

export const Tombstone = z.object({ id: uuid, deletedAt: isoTime });
export type Tombstone = z.infer<typeof Tombstone>;

export const PullQuery = z.object({
  scope: SyncScope,
  /** Max `row_version` already applied for this scope; omit for the first delta. */
  cursor: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(10000).optional(),
});
export type PullQuery = z.infer<typeof PullQuery>;

export const PullResponse = z.object({
  scope: SyncScope,
  rows: z.array(z.record(z.string(), z.unknown())),
  tombstones: z.array(Tombstone),
  /** The max `row_version` in this page; the terminal advances its cursor to it. */
  nextCursor: seq,
  /** True when more rows remain past `nextCursor`. */
  hasMore: z.boolean(),
  /** The tenant's current resync epoch (§7). */
  resyncEpoch: z.number().int().nonnegative(),
});
export type PullResponse = z.infer<typeof PullResponse>;

export const SnapshotQuery = z.object({
  scope: SyncScope,
  pageToken: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(10000).optional(),
});
export type SnapshotQuery = z.infer<typeof SnapshotQuery>;

export const SnapshotResponse = z.object({
  scope: SyncScope,
  rows: z.array(z.record(z.string(), z.unknown())),
  /** The cursor (max row_version) the full load is consistent as of. */
  asOf: seq,
  /** Present when another page remains. */
  nextPageToken: z.string().optional(),
});
export type SnapshotResponse = z.infer<typeof SnapshotResponse>;

// --- Push & command processing (sync-protocol §5) ---------------------------

/** One command in a push batch. `payload` is validated by the type's handler. */
export const SyncCommand = z.object({
  commandId: uuid,
  terminalSeq: seq,
  type: z.string().min(1).max(64),
  occurredAt: isoTime,
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type SyncCommand = z.infer<typeof SyncCommand>;

export const PushBody = z.object({
  terminalId: uuid,
  protocol: z.number().int(),
  commands: z.array(SyncCommand).min(1).max(200),
});
export type PushBody = z.infer<typeof PushBody>;

export const CommandStatus = z.enum(["applied", "duplicate", "quarantined", "held"]);
export type CommandStatus = z.infer<typeof CommandStatus>;

export const CommandResult = z.object({
  commandId: uuid,
  status: CommandStatus,
  /** What the handler created, e.g. a sale id. */
  serverRef: z.string().nullish(),
  flags: z.array(z.string()).default([]),
  /** Set when quarantined. */
  reason: z.string().nullish(),
});
export type CommandResult = z.infer<typeof CommandResult>;

export const PushResponse = z.object({
  results: z.array(CommandResult),
  /** The next `terminal_seq` the server expects from this terminal. */
  nextExpectedSeq: seq,
});
export type PushResponse = z.infer<typeof PushResponse>;

// --- Health & config (sync-protocol §3) -------------------------------------

export const HealthBody = z.object({
  terminalId: uuid,
  appVersion: z.string().max(64).optional(),
  protocolVersion: z.number().int().optional(),
  unsyncedCount: z.number().int().nonnegative().optional(),
  oldestUnsyncedAt: isoTime.nullish(),
  clockOffsetMs: z.number().int().optional(),
  lastSelfCheckAt: isoTime.nullish(),
  storageFreeBytes: z.number().int().nonnegative().optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type HealthBody = z.infer<typeof HealthBody>;

export const HealthResponse = z.object({
  ok: z.literal(true),
  serverTime: isoTime,
  resyncEpoch: z.number().int().nonnegative(),
  /** When true the device must wipe after pushing any pending commands (§2.4). */
  wipe: z.boolean(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

export const ConfigResponse = z.object({
  terminalId: uuid,
  locationId: uuid,
  protocol: z.number().int(),
  settings: z.record(z.string(), z.unknown()),
  keymap: z.record(z.string(), z.unknown()),
  features: z.array(z.string()),
});
export type ConfigResponse = z.infer<typeof ConfigResponse>;

// --- Device administration (back office, user-authed) -----------------------

export const DeviceStatus = z.enum(["active", "revoked"]);
export type DeviceStatus = z.infer<typeof DeviceStatus>;

export const DeviceParams = z.object({ terminalId: uuid });
export type DeviceParams = z.infer<typeof DeviceParams>;

export const DeviceResponse = z.object({
  terminalId: uuid,
  status: DeviceStatus,
  lastSeenAt: isoTime.nullish(),
  revokedAt: isoTime.nullish(),
  protocolVersion: z.number().int(),
});
export type DeviceResponse = z.infer<typeof DeviceResponse>;

// --- Quarantine (back office, user-authed; sync-protocol §5/C13) -------------

export const QuarantineItemStatus = z.enum(["open", "replayed", "voided"]);
export type QuarantineItemStatus = z.infer<typeof QuarantineItemStatus>;

export const QuarantineItem = z.object({
  id: uuid,
  terminalId: uuid,
  commandId: uuid,
  type: z.string(),
  terminalSeq: seq,
  occurredAt: isoTime,
  reason: z.string(),
  status: QuarantineItemStatus,
  resolution: z.string().nullish(),
  voidReason: z.string().nullish(),
  resolvedAt: isoTime.nullish(),
  createdAt: isoTime,
});
export type QuarantineItem = z.infer<typeof QuarantineItem>;

export const ListQuarantineQuery = z.object({ status: QuarantineItemStatus.optional() });
export type ListQuarantineQuery = z.infer<typeof ListQuarantineQuery>;
export const ListQuarantineResponse = z.object({ items: z.array(QuarantineItem) });
export type ListQuarantineResponse = z.infer<typeof ListQuarantineResponse>;

export const QuarantineParams = z.object({ id: uuid });
export type QuarantineParams = z.infer<typeof QuarantineParams>;

/** Fix-and-replay: optionally correct the payload, then re-run the command once. */
export const FixReplayBody = z.object({ payload: z.record(z.string(), z.unknown()).optional() });
export type FixReplayBody = z.infer<typeof FixReplayBody>;

export const VoidQuarantineBody = z.object({ reason: z.string().min(1).max(2000) });
export type VoidQuarantineBody = z.infer<typeof VoidQuarantineBody>;

export const QuarantineResponse = z.object({ item: QuarantineItem });
export type QuarantineResponse = z.infer<typeof QuarantineResponse>;

// --- Terminal health view (back office) -------------------------------------

export const TerminalHealthRow = z.object({
  terminalId: uuid,
  appVersion: z.string().nullish(),
  protocolVersion: z.number().int().nullish(),
  unsyncedCount: z.number().int().nullish(),
  oldestUnsyncedAt: isoTime.nullish(),
  clockOffsetMs: z.number().int().nullish(),
  lastSelfCheckAt: isoTime.nullish(),
  reportedAt: isoTime,
});
export type TerminalHealthRow = z.infer<typeof TerminalHealthRow>;

export const TerminalHealthResponse = z.object({ items: z.array(TerminalHealthRow) });
export type TerminalHealthResponse = z.infer<typeof TerminalHealthResponse>;

// --- Resync epoch admin (back office; sync-protocol §7) ---------------------

export const RaiseEpochBody = z.object({ reason: z.string().max(2000).optional() });
export type RaiseEpochBody = z.infer<typeof RaiseEpochBody>;

export const EpochResponse = z.object({
  epoch: z.number().int().nonnegative(),
  raisedAt: isoTime,
});
export type EpochResponse = z.infer<typeof EpochResponse>;
