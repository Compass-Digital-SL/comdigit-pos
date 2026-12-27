import type {
  ConfigResponse,
  Credentials,
  DeviceResponse,
  EnrolBody,
  EpochResponse,
  HealthBody,
  HealthResponse,
  PullResponse,
  PushBody,
  QuarantineItem,
  SnapshotResponse,
  SyncScope,
  TerminalHealthRow,
} from "@comdigit/contracts";
import { CURRENT_PROTOCOL, isProtocolSupported } from "@comdigit/contracts";
import {
  clockSkewMs,
  DEFAULT_GAP_WINDOW_MS,
  extractDedupKeys,
  isClockSkewed,
  planBatch,
} from "@comdigit/core";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../../errors.js";
import { assertLocationAllowed, permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { RevokedError, UpgradeRequiredError } from "./errors.js";
import {
  type CommandHandler,
  defaultRegistry,
  type HandlerCommand,
  type HandlerRegistry,
  QuarantineError,
} from "./handlers.js";
import {
  ACCESS_TOKEN_TTL_MS,
  type AccessTokenClaims,
  newPairingCode,
  newRefreshToken,
  PAIRING_CODE_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
} from "./tokens.js";

/**
 * The `sync` module service (T20) — the server side of the normative sync
 * protocol (docs/architecture/sync-protocol.md). Enrolment and token rotation,
 * device authentication, snapshot/pull, idempotent push with ordered processing
 * and the sequence-gap window, quarantine, terminal health, device admin and the
 * resync epoch. Pure ordering/dedup/skew decisions come from `@comdigit/core`
 * (`planBatch`, `extractDedupKeys`, `clockSkewMs`) so they agree with the POS
 * client; this layer does the IO.
 */

function secretOf(ctx: RouteContext): string {
  return ctx.request.server.appConfig.auth.secret;
}

/** The tenant's current resync epoch: max(epoch), or 0 when none raised. */
export async function currentEpoch(tx: RouteContext["tx"]): Promise<number> {
  const rows = (await tx`
    select coalesce(max(epoch), 0)::int as epoch from resync_epochs
  `) as unknown as { epoch: number }[];
  return Number(rows[0]?.epoch ?? 0);
}

// --- Enrolment & tokens (sync-protocol §2) ----------------------------------

function creds(
  claims: AccessTokenClaims,
  secret: string,
  refreshToken: string,
  refreshExpires: Date,
): Credentials {
  return {
    accessToken: signAccessToken(claims, secret),
    accessTokenExpiresAt: new Date(claims.exp).toISOString(),
    refreshToken,
    refreshTokenExpiresAt: refreshExpires.toISOString(),
  };
}

/** A manager mints a pairing code for a terminal (back office, user-authed). */
export async function createPairing(
  ctx: RouteContext,
  terminalId: string,
): Promise<{ terminalId: string; code: string; expiresAt: string }> {
  const term = (await ctx.tx`
    select location_id from terminals where id = ${terminalId}
  `) as unknown as { location_id: string }[];
  const [termRow] = term;
  if (!termRow) throw new NotFoundError("Terminal not found.");
  // A location-scoped manager may only pair terminals at their own locations.
  assertLocationAllowed(ctx, termRow.location_id);

  const code = newPairingCode();
  const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS);
  // Supersede any still-pending code for this terminal so only the latest works.
  await ctx.tx`
    update pairing_codes set status = 'expired'
      where terminal_id = ${terminalId} and status = 'pending'
  `;
  await ctx.tx`
    insert into pairing_codes (tenant_id, terminal_id, code_hash, expires_at, created_by_user_id)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${terminalId}, ${sha256Hex(code)}, ${expiresAt}, ${ctx.userId ?? null}
    )
  `;
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.device.pairing_created",
    entityType: "terminal",
    entityId: terminalId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    terminalId,
  });
  return { terminalId, code, expiresAt: expiresAt.toISOString() };
}

/** Enrol a device with a pairing code + its public key (device, public route). */
export async function enrol(
  ctx: RouteContext,
  body: EnrolBody,
): Promise<{
  terminalId: string;
  protocol: number;
  credentials: Credentials;
}> {
  if (!isProtocolSupported(body.protocol)) throw new UpgradeRequiredError();

  // Find + consume the pending, unexpired code atomically within the tenant.
  const consumed = (await ctx.tx`
    update pairing_codes
      set status = 'consumed', consumed_at = now()
      where code_hash = ${sha256Hex(body.pairingCode)}
        and status = 'pending'
        and expires_at > now()
      returning terminal_id
  `) as unknown as { terminal_id: string }[];
  const [consumedRow] = consumed;
  if (!consumedRow) throw new UnauthorizedError("Invalid or expired pairing code.");
  const terminalId = consumedRow.terminal_id;

  const term = (await ctx.tx`
    select location_id from terminals where id = ${terminalId}
  `) as unknown as { location_id: string }[];
  const [termRow] = term;
  if (!termRow) throw new NotFoundError("Terminal not found.");
  const locationId = termRow.location_id;

  const refreshToken = newRefreshToken();
  const refreshExpires = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  await ctx.tx`
    insert into device_credentials (
      tenant_id, terminal_id, public_key, refresh_token_hash,
      refresh_token_expires_at, status, protocol_version, last_seen_at
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${terminalId}, ${body.publicKey}, ${sha256Hex(refreshToken)},
      ${refreshExpires}, 'active', ${body.protocol}, now()
    )
    on conflict (tenant_id, terminal_id) do update set
      public_key = excluded.public_key,
      refresh_token_hash = excluded.refresh_token_hash,
      refresh_token_expires_at = excluded.refresh_token_expires_at,
      status = 'active', revoked_at = null, revoked_by_user_id = null, wipe_acked_at = null,
      protocol_version = excluded.protocol_version, rotated_at = now(), last_seen_at = now()
  `;
  await ctx.tx`update terminals set status = 'active' where id = ${terminalId}`;

  const claims: AccessTokenClaims = {
    tenantId: ctx.tenantId,
    terminalId,
    locationId,
    protocol: body.protocol,
    exp: Date.now() + ACCESS_TOKEN_TTL_MS,
  };
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.device.enrolled",
    entityType: "terminal",
    entityId: terminalId,
    terminalId,
  });
  return {
    terminalId,
    protocol: body.protocol,
    credentials: creds(claims, secretOf(ctx), refreshToken, refreshExpires),
  };
}

/** Rotate the access + refresh tokens with the current refresh token. */
export async function rotateToken(ctx: RouteContext, refreshToken: string): Promise<Credentials> {
  const rows = (await ctx.tx`
    select dc.terminal_id, dc.status, dc.protocol_version, t.location_id
      from device_credentials dc
      join terminals t on t.id = dc.terminal_id
      where dc.refresh_token_hash = ${sha256Hex(refreshToken)}
        and dc.refresh_token_expires_at > now()
  `) as unknown as {
    terminal_id: string;
    status: string;
    protocol_version: number;
    location_id: string;
  }[];
  const [row] = rows;
  if (!row) throw new UnauthorizedError("Invalid or expired refresh token.");
  if (row.status === "revoked") throw new RevokedError();

  const nextRefresh = newRefreshToken();
  const refreshExpires = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  // Overwriting the hash invalidates the token just presented (acceptance).
  await ctx.tx`
    update device_credentials
      set refresh_token_hash = ${sha256Hex(nextRefresh)},
          refresh_token_expires_at = ${refreshExpires},
          rotated_at = now(), last_seen_at = now()
      where terminal_id = ${row.terminal_id}
  `;
  const claims: AccessTokenClaims = {
    tenantId: ctx.tenantId,
    terminalId: row.terminal_id,
    locationId: row.location_id,
    protocol: Number(row.protocol_version),
    exp: Date.now() + ACCESS_TOKEN_TTL_MS,
  };
  return creds(claims, secretOf(ctx), nextRefresh, refreshExpires);
}

/** The authenticated device for a request, resolved from the Bearer access token. */
export interface DeviceAuth {
  terminalId: string;
  locationId: string;
  protocol: number;
  status: "active" | "revoked";
  wipeAcked: boolean;
}

/**
 * Authenticate a device call (snapshot/pull/push/health/config). Verifies the
 * Bearer access token's signature + expiry, that it is for this tenant, and loads
 * the credential. Does **not** itself reject a revoked device — the caller
 * decides (health must still answer so the device learns it must wipe; a final
 * push is allowed once). Throws 401 on a bad/absent token, 426 on an unsupported
 * protocol, 404 when the credential is gone.
 */
export async function authenticateDevice(ctx: RouteContext): Promise<DeviceAuth> {
  const header = ctx.request.headers.authorization;
  const token =
    typeof header === "string" && header.startsWith("Bearer ")
      ? header.slice("Bearer ".length).trim()
      : undefined;
  if (!token) throw new UnauthorizedError("A device access token is required.");
  const claims = verifyAccessToken(token, secretOf(ctx));
  if (!claims || claims.tenantId !== ctx.tenantId)
    throw new UnauthorizedError("Invalid device token.");
  if (!isProtocolSupported(claims.protocol)) throw new UpgradeRequiredError();

  const rows = (await ctx.tx`
    select status, wipe_acked_at from device_credentials where terminal_id = ${claims.terminalId}
  `) as unknown as { status: "active" | "revoked"; wipe_acked_at: string | null }[];
  const [cred] = rows;
  if (!cred) throw new UnauthorizedError("Unknown device.");
  await ctx.tx`
    update device_credentials set last_seen_at = now() where terminal_id = ${claims.terminalId}
  `;
  return {
    terminalId: claims.terminalId,
    locationId: claims.locationId,
    protocol: claims.protocol,
    status: cred.status,
    wipeAcked: cred.wipe_acked_at !== null,
  };
}

// --- Snapshot & pull (sync-protocol §4) -------------------------------------

/** Which table (if any) backs each pull scope, and whether it is location-scoped. */
const SCOPE_SOURCE: Record<
  SyncScope,
  { table: string; archived: boolean; byLocation?: boolean } | null
> = {
  catalog: { table: "products", archived: true },
  prices: { table: "prices", archived: true },
  stock: { table: "stock_levels", archived: false, byLocation: true },
  staff: { table: "memberships", archived: false },
  // customers (T31), settings projection and promotions (R2) have no delta
  // source at this stage: recognised scopes, served as empty pages. Owners:
  // customers → T31, settings → T38 provisioning, promotions → R2.
  customers: null,
  settings: null,
  promotions: null,
};

export async function pull(
  ctx: RouteContext,
  device: DeviceAuth,
  query: { scope: SyncScope; cursor?: number; limit?: number },
): Promise<PullResponse> {
  const limit = query.limit ?? 1000;
  const cursor = query.cursor ?? 0;
  const epoch = await currentEpoch(ctx.tx);
  const source = SCOPE_SOURCE[query.scope];
  if (!source) {
    return {
      scope: query.scope,
      rows: [],
      tombstones: [],
      nextCursor: cursor,
      hasMore: false,
      resyncEpoch: epoch,
    };
  }

  const tx = ctx.tx;
  const table = tx(source.table);
  const archivedSelect = source.archived ? tx`t.archived_at` : tx`null::timestamptz`;
  const locFilter =
    source.byLocation && device.locationId ? tx`and t.location_id = ${device.locationId}` : tx``;

  const page = (await tx`
    select t.id as id, t.row_version as row_version, ${archivedSelect} as archived_at, to_jsonb(t) as row
      from ${table} t
      where t.row_version > ${cursor} ${locFilter}
      order by t.row_version asc
      limit ${limit + 1}
  `) as unknown as {
    id: string;
    row_version: string;
    archived_at: string | null;
    row: Record<string, unknown>;
  }[];

  const hasMore = page.length > limit;
  const items = hasMore ? page.slice(0, limit) : page;
  const rows: Record<string, unknown>[] = [];
  const tombstones: { id: string; deletedAt: string }[] = [];
  for (const r of items) {
    if (r.archived_at)
      tombstones.push({ id: r.id, deletedAt: new Date(r.archived_at).toISOString() });
    else rows.push(r.row);
  }
  const lastRow = items.at(-1);
  const nextCursor = lastRow ? Number(lastRow.row_version) : cursor;
  return { scope: query.scope, rows, tombstones, nextCursor, hasMore, resyncEpoch: epoch };
}

export async function snapshot(
  ctx: RouteContext,
  device: DeviceAuth,
  query: { scope: SyncScope; pageToken?: string; limit?: number },
): Promise<SnapshotResponse> {
  const limit = query.limit ?? 1000;
  const from = query.pageToken ? Number(query.pageToken) : 0;
  const source = SCOPE_SOURCE[query.scope];
  if (!source) return { scope: query.scope, rows: [], asOf: 0 };

  const tx = ctx.tx;
  const table = tx(source.table);
  const archivedFilter = source.archived ? tx`and t.archived_at is null` : tx``;
  const locFilter =
    source.byLocation && device.locationId ? tx`and t.location_id = ${device.locationId}` : tx``;

  const asOfRows = (await tx`
    select coalesce(max(row_version), 0) as as_of from ${table} t where true ${locFilter}
  `) as unknown as { as_of: string }[];
  const asOf = Number(asOfRows[0]?.as_of ?? 0);

  const page = (await tx`
    select t.row_version as row_version, to_jsonb(t) as row
      from ${table} t
      where t.row_version > ${from} and t.row_version <= ${asOf} ${archivedFilter} ${locFilter}
      order by t.row_version asc
      limit ${limit + 1}
  `) as unknown as { row_version: string; row: Record<string, unknown> }[];

  const hasMore = page.length > limit;
  const items = hasMore ? page.slice(0, limit) : page;
  const result: SnapshotResponse = { scope: query.scope, rows: items.map((r) => r.row), asOf };
  const lastRow = items.at(-1);
  if (hasMore && lastRow) result.nextPageToken = String(lastRow.row_version);
  return result;
}

// --- Push & command processing (sync-protocol §5) ---------------------------

/** The next contiguous terminal_seq the server expects (applied/quarantined only). */
async function nextExpectedSeq(tx: RouteContext["tx"], terminalId: string): Promise<number> {
  const rows = (await tx`
    select coalesce(max(terminal_seq), -1) as max_seq
      from sync_commands
      where terminal_id = ${terminalId} and status in ('applied', 'quarantined')
  `) as unknown as { max_seq: string }[];
  return Number(rows[0]?.max_seq ?? -1) + 1;
}

interface ApplyOutcome {
  status: "applied" | "quarantined";
  serverRef: string | null;
  flags: string[];
  reason?: string;
}

/** Run a command's handler (or quarantine it), with the clock-skew flag (C12). */
async function runHandler(
  ctx: RouteContext,
  registry: HandlerRegistry,
  cmd: HandlerCommand,
  nowMs: number,
): Promise<ApplyOutcome> {
  const flags: string[] = [];
  if (isClockSkewed(clockSkewMs(Date.parse(cmd.occurredAt), nowMs))) flags.push("clock_skew");
  const handler: CommandHandler | undefined = registry.get(cmd.type);
  if (!handler) {
    return {
      status: "quarantined",
      serverRef: null,
      flags,
      reason: `unknown command type: ${cmd.type}`,
    };
  }
  try {
    const result = await handler({ tx: ctx.tx, tenantId: ctx.tenantId, userId: ctx.userId }, cmd);
    return {
      status: "applied",
      serverRef: result.serverRef ?? null,
      flags: [...flags, ...(result.flags ?? [])],
    };
  } catch (err) {
    if (err instanceof QuarantineError) {
      return { status: "quarantined", serverRef: null, flags, reason: err.reason };
    }
    throw err;
  }
}

async function parkQuarantine(
  ctx: RouteContext,
  cmd: HandlerCommand,
  reason: string,
): Promise<void> {
  await ctx.tx`
    insert into sync_quarantine (tenant_id, terminal_id, command_id, type, terminal_seq, occurred_at, payload, reason)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${cmd.terminalId}, ${cmd.commandId}, ${cmd.type}, ${cmd.terminalSeq},
      ${cmd.occurredAt}, ${ctx.tx.json(cmd.payload as never)}, ${reason}
    )
    on conflict (tenant_id, command_id) do nothing
  `;
}

/** Insert a freshly-processed command row with its outcome. */
async function insertCommand(
  ctx: RouteContext,
  cmd: HandlerCommand,
  status: "applied" | "quarantined" | "held",
  outcome: { serverRef?: string | null; flags?: string[] },
  epoch: number,
): Promise<void> {
  const keys = extractDedupKeys(cmd.payload);
  await ctx.tx`
    insert into sync_commands (
      tenant_id, terminal_id, command_id, terminal_seq, type, occurred_at,
      payload, status, server_ref, sale_id, receipt_no, flags, resync_epoch
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${cmd.terminalId}, ${cmd.commandId}, ${cmd.terminalSeq}, ${cmd.type}, ${cmd.occurredAt},
      ${ctx.tx.json(cmd.payload as never)}, ${status}, ${outcome.serverRef ?? null},
      ${keys.saleId ?? null}, ${keys.receiptNo ?? null},
      ${ctx.tx.json(outcome.flags ?? [])}, ${epoch}
    )
  `;
}

/**
 * Apply any held commands whose gap window has expired (sync-protocol §5, C4).
 * After the window the missing seq is presumed lost: held commands apply in seq
 * order and a `sequence_gap` incident is recorded for the manager. Safe to call
 * on every push and from a background sweep. `nowMs`/`windowMs` are injectable
 * for tests. Returns the number of gaps resolved this pass.
 */
export async function drainExpiredHolds(
  ctx: RouteContext,
  terminalId: string,
  opts: { nowMs?: number; registry?: HandlerRegistry } = {},
): Promise<number> {
  const nowMs = opts.nowMs ?? Date.now();
  const registry = opts.registry ?? defaultRegistry;
  const gaps = (await ctx.tx`
    select id, expected_seq from sequence_gaps
      where terminal_id = ${terminalId} and status = 'open' and window_expires_at <= ${new Date(nowMs)}
      order by expected_seq asc
  `) as unknown as { id: string; expected_seq: string }[];
  if (gaps.length === 0) return 0;

  const epoch = await currentEpoch(ctx.tx);
  const held = (await ctx.tx`
    select command_id, terminal_id, terminal_seq, type, occurred_at, payload
      from sync_commands
      where terminal_id = ${terminalId} and status = 'held'
      order by terminal_seq asc
  `) as unknown as {
    command_id: string;
    terminal_id: string;
    terminal_seq: string;
    type: string;
    occurred_at: string;
    payload: Record<string, unknown>;
  }[];

  for (const h of held) {
    const cmd: HandlerCommand = {
      commandId: h.command_id,
      terminalId: h.terminal_id,
      terminalSeq: Number(h.terminal_seq),
      type: h.type,
      occurredAt: new Date(h.occurred_at).toISOString(),
      payload: h.payload ?? {},
    };
    const outcome = await runHandler(ctx, registry, cmd, nowMs);
    if (outcome.status === "quarantined")
      await parkQuarantine(ctx, cmd, outcome.reason ?? "rejected");
    await ctx.tx`
      update sync_commands
        set status = ${outcome.status}, server_ref = ${outcome.serverRef},
            flags = ${ctx.tx.json(outcome.flags)}, resync_epoch = ${epoch}, updated_at = now()
        where command_id = ${h.command_id}
    `;
  }
  for (const g of gaps) {
    await ctx.tx`
      update sequence_gaps set status = 'applied', resolved_at = now() where id = ${g.id}
    `;
    await auditRecord(ctx.tx, ctx.tenantId, {
      action: "sync.sequence_gap",
      entityType: "terminal",
      entityId: terminalId,
      terminalId,
      reason: `held commands applied after the gap window; missing seq ${g.expected_seq}`,
    });
  }
  return gaps.length;
}

/** Process a push batch (sync-protocol §5). Ordered, idempotent, gap-aware. */
export async function processPush(
  ctx: RouteContext,
  body: PushBody,
  opts: { nowMs?: number; windowMs?: number; registry?: HandlerRegistry } = {},
): Promise<{ results: PushResponseResult[]; nextExpectedSeq: number }> {
  if (!isProtocolSupported(body.protocol)) throw new UpgradeRequiredError();
  const nowMs = opts.nowMs ?? Date.now();
  const windowMs = opts.windowMs ?? DEFAULT_GAP_WINDOW_MS;
  const registry = opts.registry ?? defaultRegistry;
  const terminalId = body.terminalId;

  // Serialise per terminal so concurrent pushes process in a defined order.
  await ctx.tx`select pg_advisory_xact_lock(hashtext(${`${ctx.tenantId}:${terminalId}`}))`;

  // Overdue holds first, so expected advances before this batch is planned.
  await drainExpiredHolds(ctx, terminalId, { nowMs, registry });

  const epoch = await currentEpoch(ctx.tx);
  const expected = await nextExpectedSeq(ctx.tx, terminalId);

  // Which incoming commands are already stored (replays → duplicate)?
  const incomingIds = body.commands.map((c) => c.commandId);
  const existing = (await ctx.tx`
    select command_id, status, server_ref, flags
      from sync_commands
      where terminal_id = ${terminalId} and command_id in ${ctx.tx(incomingIds)}
  `) as unknown as {
    command_id: string;
    status: string;
    server_ref: string | null;
    flags: string[];
  }[];
  const storedById = new Map(existing.map((r) => [r.command_id, r]));

  // Stored held commands participate in the ordering plan (a fill applies them).
  const storedHeld = (await ctx.tx`
    select command_id, terminal_seq, type, occurred_at, payload
      from sync_commands
      where terminal_id = ${terminalId} and status = 'held'
      order by terminal_seq asc
  `) as unknown as {
    command_id: string;
    terminal_seq: string;
    type: string;
    occurred_at: string;
    payload: Record<string, unknown>;
  }[];

  const fresh = body.commands.filter((c) => !storedById.has(c.commandId));
  const freshSeqs = fresh.map((c) => c.terminalSeq);
  const heldSeqs = storedHeld.map((h) => Number(h.terminal_seq));
  const plan = planBatch(expected, [...freshSeqs, ...heldSeqs]);

  // Apply/hold fresh commands in seq order.
  const outcomeBySeq = new Map<number, ApplyOutcome | "held">();
  for (const cmd of [...fresh].sort((a, b) => a.terminalSeq - b.terminalSeq)) {
    const decision = plan.decisions.get(cmd.terminalSeq);
    const hc: HandlerCommand = {
      commandId: cmd.commandId,
      terminalId,
      terminalSeq: cmd.terminalSeq,
      type: cmd.type,
      occurredAt: cmd.occurredAt,
      payload: cmd.payload,
    };
    if (decision === "apply") {
      const outcome = await runHandler(ctx, registry, hc, nowMs);
      await insertCommand(ctx, hc, outcome.status, outcome, epoch);
      if (outcome.status === "quarantined")
        await parkQuarantine(ctx, hc, outcome.reason ?? "rejected");
      outcomeBySeq.set(cmd.terminalSeq, outcome);
    } else if (decision === "held") {
      await insertCommand(ctx, hc, "held", { flags: [] }, epoch);
      outcomeBySeq.set(cmd.terminalSeq, "held");
    } else {
      // seq < expected with a new command_id — a stale/anomalous command. Never
      // lost: quarantine for review (C13).
      const reason = `stale sequence ${cmd.terminalSeq} (already past expected ${expected})`;
      await insertCommand(ctx, hc, "quarantined", { flags: [] }, epoch);
      await parkQuarantine(ctx, hc, reason);
      outcomeBySeq.set(cmd.terminalSeq, {
        status: "quarantined",
        serverRef: null,
        flags: [],
        reason,
      });
    }
  }

  // A fill may have made stored held commands contiguous — apply them now.
  for (const h of storedHeld) {
    if (plan.decisions.get(Number(h.terminal_seq)) !== "apply") continue;
    const hc: HandlerCommand = {
      commandId: h.command_id,
      terminalId,
      terminalSeq: Number(h.terminal_seq),
      type: h.type,
      occurredAt: new Date(h.occurred_at).toISOString(),
      payload: h.payload ?? {},
    };
    const outcome = await runHandler(ctx, registry, hc, nowMs);
    if (outcome.status === "quarantined")
      await parkQuarantine(ctx, hc, outcome.reason ?? "rejected");
    await ctx.tx`
      update sync_commands set status = ${outcome.status}, server_ref = ${outcome.serverRef},
             flags = ${ctx.tx.json(outcome.flags)}, updated_at = now()
        where command_id = ${h.command_id}
    `;
  }

  // Open a gap incident when the batch left a hole; heal any gap now filled.
  if (plan.gapAt !== null) {
    const heldFrom = Math.min(
      ...[...plan.decisions.entries()].filter(([, d]) => d === "held").map(([s]) => s),
    );
    await ctx.tx`
      insert into sequence_gaps (tenant_id, terminal_id, expected_seq, held_from_seq, window_expires_at)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${terminalId}, ${plan.gapAt}, ${Number.isFinite(heldFrom) ? heldFrom : plan.gapAt},
        ${new Date(nowMs + windowMs)}
      )
      on conflict (tenant_id, terminal_id, expected_seq) do nothing
    `;
  }
  const newExpected = await nextExpectedSeq(ctx.tx, terminalId);
  // A gap whose missing seq is now applied, within its window, heals with no incident.
  await ctx.tx`
    update sequence_gaps set status = 'healed', resolved_at = now()
      where terminal_id = ${terminalId} and status = 'open' and expected_seq < ${newExpected}
  `;

  const results: PushResponseResult[] = body.commands.map((c) => {
    const stored = storedById.get(c.commandId);
    if (stored) {
      return {
        commandId: c.commandId,
        status: "duplicate" as const,
        serverRef: stored.server_ref,
        flags: Array.isArray(stored.flags) ? stored.flags : [],
      };
    }
    const outcome = outcomeBySeq.get(c.terminalSeq);
    if (outcome === "held" || outcome === undefined) {
      return { commandId: c.commandId, status: "held" as const, serverRef: null, flags: [] };
    }
    const base = {
      commandId: c.commandId,
      status: outcome.status,
      serverRef: outcome.serverRef,
      flags: outcome.flags,
    };
    return outcome.reason ? { ...base, reason: outcome.reason } : base;
  });

  return { results, nextExpectedSeq: newExpected };
}

interface PushResponseResult {
  commandId: string;
  status: "applied" | "duplicate" | "quarantined" | "held";
  serverRef?: string | null;
  flags: string[];
  reason?: string;
}

// --- Health & config (sync-protocol §3) -------------------------------------

export async function ingestHealth(
  ctx: RouteContext,
  device: DeviceAuth,
  body: HealthBody,
): Promise<HealthResponse> {
  await ctx.tx`
    insert into terminal_health (
      tenant_id, terminal_id, app_version, protocol_version, unsynced_count,
      oldest_unsynced_at, clock_offset_ms, last_self_check_at, storage_free_bytes, details
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${device.terminalId}, ${body.appVersion ?? null}, ${body.protocolVersion ?? null},
      ${body.unsyncedCount ?? null}, ${body.oldestUnsyncedAt ?? null}, ${body.clockOffsetMs ?? null},
      ${body.lastSelfCheckAt ?? null}, ${body.storageFreeBytes ?? null}, ${ctx.tx.json((body.details ?? {}) as never)}
    )
  `;
  return {
    ok: true,
    serverTime: new Date().toISOString(),
    resyncEpoch: await currentEpoch(ctx.tx),
    wipe: device.status === "revoked",
  };
}

export async function getConfig(ctx: RouteContext, device: DeviceAuth): Promise<ConfigResponse> {
  const rows = (await ctx.tx`
    select l.id as location_id, coalesce(t.settings, '{}'::jsonb) as settings
      from terminals term
      join locations l on l.id = term.location_id
      cross join (select settings from tenants limit 1) t
      where term.id = ${device.terminalId}
  `) as unknown as { location_id: string; settings: Record<string, unknown> }[];
  const [cfg] = rows;
  if (!cfg) throw new NotFoundError("Terminal not found.");
  // keymap and the feature registry are projected by the POS client task (T21)
  // and provisioning (T38); served empty here so config is well-formed today.
  return {
    terminalId: device.terminalId,
    locationId: cfg.location_id,
    protocol: device.protocol,
    settings: cfg.settings ?? {},
    keymap: {},
    features: [],
  };
}

// --- Device administration (back office) ------------------------------------

export async function listDevices(ctx: RouteContext): Promise<DeviceResponse[]> {
  // Location-scoped managers only see devices at their permitted locations
  // (null = all locations). Consistent with getDevice/revokeDevice.
  const allowed = permittedLocations(ctx);
  const locFilter = allowed ? ctx.tx`and t.location_id = any(${allowed})` : ctx.tx``;
  const rows = (await ctx.tx`
    select dc.terminal_id, dc.status, dc.last_seen_at, dc.revoked_at, dc.protocol_version
      from device_credentials dc
      join terminals t on t.id = dc.terminal_id
      where true ${locFilter}
      order by dc.last_seen_at desc nulls last
  `) as unknown as {
    terminal_id: string;
    status: "active" | "revoked";
    last_seen_at: string | null;
    revoked_at: string | null;
    protocol_version: number;
  }[];
  return rows.map((r) => ({
    terminalId: r.terminal_id,
    status: r.status,
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    protocolVersion: Number(r.protocol_version),
  }));
}

export async function getDevice(ctx: RouteContext, terminalId: string): Promise<DeviceResponse> {
  const rows = (await ctx.tx`
    select dc.terminal_id, dc.status, dc.last_seen_at, dc.revoked_at, dc.protocol_version, t.location_id
      from device_credentials dc
      join terminals t on t.id = dc.terminal_id
      where dc.terminal_id = ${terminalId}
  `) as unknown as {
    terminal_id: string;
    status: "active" | "revoked";
    last_seen_at: string | null;
    revoked_at: string | null;
    protocol_version: number;
    location_id: string;
  }[];
  const [r] = rows;
  if (!r) throw new NotFoundError("Device not enrolled.");
  // A location-scoped manager may only see devices at their own locations.
  assertLocationAllowed(ctx, r.location_id);
  return {
    terminalId: r.terminal_id,
    status: r.status,
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    protocolVersion: Number(r.protocol_version),
  };
}

export async function revokeDevice(ctx: RouteContext, terminalId: string): Promise<DeviceResponse> {
  // Scope the revoke to the actor's locations before mutating.
  const owner = (await ctx.tx`
    select t.location_id
      from device_credentials dc join terminals t on t.id = dc.terminal_id
      where dc.terminal_id = ${terminalId}
  `) as unknown as { location_id: string }[];
  const [ownerRow] = owner;
  if (!ownerRow) throw new NotFoundError("Device not enrolled.");
  assertLocationAllowed(ctx, ownerRow.location_id);

  const rows = (await ctx.tx`
    update device_credentials
      set status = 'revoked', revoked_at = now(), revoked_by_user_id = ${ctx.userId ?? null}
      where terminal_id = ${terminalId}
      returning terminal_id, status, last_seen_at, revoked_at, protocol_version
  `) as unknown as {
    terminal_id: string;
    status: "active" | "revoked";
    last_seen_at: string | null;
    revoked_at: string | null;
    protocol_version: number;
  }[];
  const [r] = rows;
  if (!r) throw new NotFoundError("Device not enrolled.");
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.device.revoked",
    entityType: "terminal",
    entityId: terminalId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    terminalId,
  });
  return {
    terminalId: r.terminal_id,
    status: r.status,
    lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    protocolVersion: Number(r.protocol_version),
  };
}

/** Mark a revoked device's wipe as acknowledged (allows the single final push). */
export async function ackWipe(ctx: RouteContext, terminalId: string): Promise<void> {
  await ctx.tx`
    update device_credentials set wipe_acked_at = now()
      where terminal_id = ${terminalId} and wipe_acked_at is null
  `;
}

// --- Quarantine (back office; sync-protocol §5/C13) --------------------------

function toQuarantineItem(r: Record<string, unknown>): QuarantineItem {
  return {
    id: r.id as string,
    terminalId: r.terminal_id as string,
    commandId: r.command_id as string,
    type: r.type as string,
    terminalSeq: Number(r.terminal_seq),
    occurredAt: new Date(r.occurred_at as string).toISOString(),
    reason: r.reason as string,
    status: r.status as QuarantineItem["status"],
    resolution: (r.resolution as string | null) ?? null,
    voidReason: (r.void_reason as string | null) ?? null,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at as string).toISOString() : null,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

export async function listQuarantine(
  ctx: RouteContext,
  status?: QuarantineItem["status"],
): Promise<QuarantineItem[]> {
  const tx = ctx.tx;
  const filter = status ? tx`where status = ${status}` : tx``;
  const rows = (await tx`
    select * from sync_quarantine ${filter} order by created_at desc
  `) as unknown as Record<string, unknown>[];
  return rows.map(toQuarantineItem);
}

export async function replayQuarantine(
  ctx: RouteContext,
  id: string,
  payloadOverride: Record<string, unknown> | undefined,
  opts: { registry?: HandlerRegistry } = {},
): Promise<QuarantineItem> {
  const registry = opts.registry ?? defaultRegistry;
  const rows = (await ctx.tx`
    select * from sync_quarantine where id = ${id} and status = 'open'
  `) as unknown as Record<string, unknown>[];
  const [q] = rows;
  if (!q) throw new NotFoundError("Open quarantine item not found.");
  const cmd: HandlerCommand = {
    commandId: q.command_id as string,
    terminalId: q.terminal_id as string,
    terminalSeq: Number(q.terminal_seq),
    type: q.type as string,
    occurredAt: new Date(q.occurred_at as string).toISOString(),
    payload: payloadOverride ?? (q.payload as Record<string, unknown>) ?? {},
  };
  const outcome = await runHandler(ctx, registry, cmd, Date.now());
  if (outcome.status === "quarantined") {
    throw new BadRequestError(`Replay still failed: ${outcome.reason ?? "rejected"}`);
  }
  // Promote the parked command row to applied (fix-and-replay applies once).
  await ctx.tx`
    update sync_commands
      set status = 'applied', server_ref = ${outcome.serverRef}, payload = ${ctx.tx.json(cmd.payload as never)},
          flags = ${ctx.tx.json(outcome.flags)}, updated_at = now()
      where command_id = ${cmd.commandId}
  `;
  const updated = (await ctx.tx`
    update sync_quarantine
      set status = 'replayed', resolution = 'fix-and-replay',
          resolved_by_user_id = ${ctx.userId ?? null}, resolved_at = now()
      where id = ${id}
      returning *
  `) as unknown as Record<string, unknown>[];
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.quarantine.replayed",
    entityType: "sync_command",
    entityId: cmd.commandId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    terminalId: cmd.terminalId,
  });
  const [updatedRow] = updated;
  if (!updatedRow) throw new NotFoundError("Open quarantine item not found.");
  return toQuarantineItem(updatedRow);
}

export async function voidQuarantine(
  ctx: RouteContext,
  id: string,
  reason: string,
): Promise<QuarantineItem> {
  const updated = (await ctx.tx`
    update sync_quarantine
      set status = 'voided', void_reason = ${reason},
          resolved_by_user_id = ${ctx.userId ?? null}, resolved_at = now()
      where id = ${id} and status = 'open'
      returning *
  `) as unknown as Record<string, unknown>[];
  const [voidedRow] = updated;
  if (!voidedRow) throw new NotFoundError("Open quarantine item not found.");
  const item = toQuarantineItem(voidedRow);
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.quarantine.voided",
    entityType: "sync_command",
    entityId: item.commandId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    terminalId: item.terminalId,
    reason,
  });
  return item;
}

// --- Terminal health view & resync epoch (back office) ----------------------

export async function terminalHealthView(ctx: RouteContext): Promise<TerminalHealthRow[]> {
  // Location-scoped managers only see health for terminals at their permitted
  // locations (null = all). Consistent with the device routes.
  const allowed = permittedLocations(ctx);
  const locFilter = allowed ? ctx.tx`and t.location_id = any(${allowed})` : ctx.tx``;
  const rows = (await ctx.tx`
    select distinct on (th.terminal_id)
      th.terminal_id, th.app_version, th.protocol_version, th.unsynced_count, th.oldest_unsynced_at,
      th.clock_offset_ms, th.last_self_check_at, th.reported_at
      from terminal_health th
      join terminals t on t.id = th.terminal_id
      where true ${locFilter}
      order by th.terminal_id, th.reported_at desc
  `) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    terminalId: r.terminal_id as string,
    appVersion: (r.app_version as string | null) ?? null,
    protocolVersion: r.protocol_version !== null ? Number(r.protocol_version) : null,
    unsyncedCount: r.unsynced_count !== null ? Number(r.unsynced_count) : null,
    oldestUnsyncedAt: r.oldest_unsynced_at
      ? new Date(r.oldest_unsynced_at as string).toISOString()
      : null,
    clockOffsetMs: r.clock_offset_ms !== null ? Number(r.clock_offset_ms) : null,
    lastSelfCheckAt: r.last_self_check_at
      ? new Date(r.last_self_check_at as string).toISOString()
      : null,
    reportedAt: new Date(r.reported_at as string).toISOString(),
  }));
}

export async function raiseEpoch(
  ctx: RouteContext,
  reason: string | undefined,
): Promise<EpochResponse> {
  const next = (await currentEpoch(ctx.tx)) + 1;
  const rows = (await ctx.tx`
    insert into resync_epochs (tenant_id, epoch, raised_by_user_id, reason)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${next}, ${ctx.userId ?? null}, ${reason ?? null})
    returning epoch, created_at
  `) as unknown as { epoch: number; created_at: string }[];
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sync.resync_epoch_raised",
    entityType: "tenant",
    entityId: ctx.tenantId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: reason ?? null,
  });
  const [raised] = rows;
  return {
    epoch: raised ? Number(raised.epoch) : next,
    raisedAt: raised ? new Date(raised.created_at).toISOString() : new Date().toISOString(),
  };
}

export async function getEpoch(ctx: RouteContext): Promise<EpochResponse> {
  const rows = (await ctx.tx`
    select epoch, created_at from resync_epochs order by epoch desc limit 1
  `) as unknown as { epoch: number; created_at: string }[];
  const [latest] = rows;
  if (!latest) {
    return { epoch: 0, raisedAt: new Date(0).toISOString() };
  }
  return { epoch: Number(latest.epoch), raisedAt: new Date(latest.created_at).toISOString() };
}

export { CURRENT_PROTOCOL };
