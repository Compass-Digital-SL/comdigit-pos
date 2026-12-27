import {
  bigint,
  index,
  integer,
  jsonb,
  pgEnum,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * The `sync` module schema (T20): device enrolment credentials and the
 * server-side machinery of the normative sync protocol
 * (docs/architecture/sync-protocol.md). The CREATE TABLE DDL — the source of
 * truth — lives in migrations/0014_sync.sql; these definitions mirror it for
 * typed access and to register the tables for FORCE RLS + the row_version
 * trigger + per-role grants (applied by migrate()) and with the isolation suite.
 *
 * The enum value sets mirror the Postgres enums created in 0014_sync.sql.
 */

export const pairingCodeStatus = pgEnum("pairing_code_status", ["pending", "consumed", "expired"]);
export const deviceCredentialStatus = pgEnum("device_credential_status", ["active", "revoked"]);
/** Stored outcome of a pushed command. `duplicate` is a *response*, never stored. */
export const syncCommandStatus = pgEnum("sync_command_status", ["held", "applied", "quarantined"]);
export const sequenceGapStatus = pgEnum("sequence_gap_status", ["open", "healed", "applied"]);
export const quarantineStatus = pgEnum("quarantine_status", ["open", "replayed", "voided"]);

/**
 * A short-lived pairing code (8 chars, 10 min TTL — sync-protocol §2.1) a
 * manager mints for a terminal. The code is stored **hashed**; enrolment looks
 * it up by hash within the resolved tenant and consumes it atomically.
 */
export const pairingCodes = tenantTable(
  "pairing_codes",
  {
    terminalId: uuid("terminal_id").notNull(),
    /** SHA-256 of the 8-char code; the plaintext is shown to the manager once. */
    codeHash: text("code_hash").notNull(),
    status: pairingCodeStatus("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id"),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("pairing_codes_tenant_hash_key").on(self.tenantId!, self.codeHash!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("pairing_codes_tenant_terminal_idx").on(self.tenantId!, self.terminalId!),
    ],
  },
);

/**
 * The device credential issued to a terminal at enrolment (sync-protocol §2.2).
 * The rotating refresh token is stored **hashed at rest**; the 15-min access
 * token is a signed JWT and is never stored. Rotation overwrites the hash in
 * place, which invalidates the previous refresh token (acceptance criterion).
 * One row per terminal.
 */
export const deviceCredentials = tenantTable(
  "device_credentials",
  {
    terminalId: uuid("terminal_id").notNull(),
    /** The device's enrolment public key (base64 SPKI); binds future rotations. */
    publicKey: text("public_key").notNull(),
    /** SHA-256 of the current refresh token. Rotating replaces this value. */
    refreshTokenHash: text("refresh_token_hash").notNull(),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }).notNull(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    status: deviceCredentialStatus("status").notNull().default("active"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByUserId: text("revoked_by_user_id"),
    /** Set once the revoked device has confirmed the wipe instruction. */
    wipeAckedAt: timestamp("wipe_acked_at", { withTimezone: true }),
    /** Last protocol version negotiated by the terminal. */
    protocolVersion: integer("protocol_version").notNull().default(1),
  },
  {
    extra: (self) => [
      // One credential per terminal; also the composite FK target.
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("device_credentials_tenant_terminal_key").on(self.tenantId!, self.terminalId!),
    ],
  },
);

/**
 * The idempotent command ledger (sync-protocol §5, C2). Every pushed command is
 * stored once, keyed by `command_id`; a replay returns the stored result. Extra
 * unique keys on `sale_id` and `(terminal_id, receipt_no)` catch duplicates that
 * arrive with a fresh `command_id` after a crash/restore. A `held` command (seq
 * gap) is updated to `applied` once the gap clears, so this is not append-only.
 */
export const syncCommands = tenantTable(
  "sync_commands",
  {
    terminalId: uuid("terminal_id").notNull(),
    /** Client-generated UUIDv7; the primary idempotency key. */
    commandId: uuid("command_id").notNull(),
    /** Per-terminal monotonic sequence; processing order. */
    terminalSeq: bigint("terminal_seq", { mode: "bigint" }).notNull(),
    type: text("type").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb("payload").notNull().default({}),
    status: syncCommandStatus("status").notNull(),
    /** A reference to what the handler created, e.g. the sale id. */
    serverRef: text("server_ref"),
    /** Secondary dedup keys (sync-protocol §5). Nullable: not every command has them. */
    saleId: uuid("sale_id"),
    receiptNo: text("receipt_no"),
    /** Non-fatal annotations (possible_duplicate, negative_stock, …). */
    flags: jsonb("flags").notNull().default([]),
    /** The resync epoch in force when this command was received (§7 restore). */
    resyncEpoch: integer("resync_epoch").notNull().default(0),
  },
  {
    extra: (self) => [
      // Primary idempotency key.
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sync_commands_tenant_command_key").on(self.tenantId!, self.commandId!),
      // Ordered processing + gap detection lead with (tenant, terminal, seq); also unique.
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sync_commands_tenant_terminal_seq_key").on(
        self.tenantId!,
        self.terminalId!,
        self.terminalSeq!,
      ),
    ],
  },
);

/**
 * A recorded out-of-order gap (sync-protocol §5, C4). When a `terminal_seq`
 * arrives ahead of the expected one, the later commands are held; this row
 * tracks the missing seq and its 10-minute window. It is `healed` if the gap is
 * filled in time (no incident), else `applied` with a manager incident.
 */
export const sequenceGaps = tenantTable(
  "sequence_gaps",
  {
    terminalId: uuid("terminal_id").notNull(),
    /** The first missing seq in the gap. */
    expectedSeq: bigint("expected_seq", { mode: "bigint" }).notNull(),
    /** The out-of-order seq that triggered the hold. */
    heldFromSeq: bigint("held_from_seq", { mode: "bigint" }).notNull(),
    status: sequenceGapStatus("status").notNull().default("open"),
    windowExpiresAt: timestamp("window_expires_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sequence_gaps_tenant_terminal_expected_key").on(
        self.tenantId!,
        self.terminalId!,
        self.expectedSeq!,
      ),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sequence_gaps_tenant_status_idx").on(
        self.tenantId!,
        self.status!,
        self.windowExpiresAt!,
      ),
    ],
  },
);

/**
 * Quarantine (sync-protocol §5/C13): a command the server could not apply is
 * parked here with a reason, never discarded. Back office reviews it:
 * fix-and-replay or void-with-reason (both audited).
 */
export const syncQuarantine = tenantTable(
  "sync_quarantine",
  {
    terminalId: uuid("terminal_id").notNull(),
    commandId: uuid("command_id").notNull(),
    type: text("type").notNull(),
    terminalSeq: bigint("terminal_seq", { mode: "bigint" }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    payload: jsonb("payload").notNull().default({}),
    reason: text("reason").notNull(),
    status: quarantineStatus("status").notNull().default("open"),
    resolution: text("resolution"),
    voidReason: text("void_reason"),
    resolvedByUserId: text("resolved_by_user_id"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sync_quarantine_tenant_command_key").on(self.tenantId!, self.commandId!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sync_quarantine_tenant_status_idx").on(self.tenantId!, self.status!, self.createdAt!),
    ],
  },
);

/**
 * Terminal health reports (sync-protocol §3 `/health`). Append-only history; the
 * back-office view reads the latest row per terminal for unsynced count/age,
 * version, clock offset and last self-check.
 */
export const terminalHealth = tenantTable(
  "terminal_health",
  {
    terminalId: uuid("terminal_id").notNull(),
    reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
    appVersion: text("app_version"),
    protocolVersion: integer("protocol_version"),
    unsyncedCount: integer("unsynced_count"),
    oldestUnsyncedAt: timestamp("oldest_unsynced_at", { withTimezone: true }),
    clockOffsetMs: integer("clock_offset_ms"),
    lastSelfCheckAt: timestamp("last_self_check_at", { withTimezone: true }),
    storageFreeBytes: bigint("storage_free_bytes", { mode: "bigint" }),
    /** Self-check findings and other structured diagnostics. */
    details: jsonb("details").notNull().default({}),
  },
  {
    appendOnly: true,
    extra: (self) => [
      // Latest-per-terminal lookup (reported_at desc).
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("terminal_health_tenant_terminal_idx").on(
        self.tenantId!,
        self.terminalId!,
        self.reportedAt!,
      ),
    ],
  },
);

/**
 * Resync epoch (sync-protocol §7). After a server restore, an operator raises
 * the epoch; terminals re-push everything newer than the restore point (dedup
 * makes this safe). Append-only history; the current epoch is `max(epoch)` for
 * the tenant.
 */
export const resyncEpochs = tenantTable(
  "resync_epochs",
  {
    epoch: integer("epoch").notNull(),
    raisedByUserId: text("raised_by_user_id"),
    reason: text("reason"),
  },
  {
    appendOnly: true,
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("resync_epochs_tenant_epoch_key").on(self.tenantId!, self.epoch!),
    ],
  },
);
