import { createHash } from "node:crypto";
import type { AuditEntry, AuditQuery } from "@comdigit/contracts";
import type { TenantTx } from "../../db.js";

/**
 * The `audit` module service (T09; security.md "audit"). An append-only,
 * tamper-evident log of every sensitive action. {@link record} is the helper
 * later tasks call (`audit.record(...)`) from inside their own request
 * transaction, so the action and its audit row commit together. Tamper evidence
 * is a per-tenant hash chain: each row's `hash` covers its fields plus the
 * previous row's `hash`, rows are ordered by the per-DB monotonic `row_version`,
 * and {@link verifyChain} recomputes the chain to detect any edit or deletion.
 *
 * The app role has SELECT + INSERT only on `audit_log` (append-only grant), so a
 * row can never be updated or removed through the application.
 */

export interface AuditInput {
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
  impersonatorUserId?: string | null;
  reason?: string | null;
  beforeSummary?: unknown;
  afterSummary?: unknown;
  ip?: string | null;
  terminalId?: string | null;
}

/** Deterministic JSON: object keys sorted recursively, so hashing is stable. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** The exact bytes a row's hash is computed over (chain-linked by prevHash). */
export function computeAuditHash(
  tenantId: string,
  prevHash: string | null,
  payload: {
    action: string;
    entityType: string | null;
    entityId: string | null;
    actorUserId: string | null;
    impersonatorUserId: string | null;
    reason: string | null;
    beforeSummary: unknown;
    afterSummary: unknown;
    ip: string | null;
    terminalId: string | null;
    occurredAt: string;
  },
): string {
  const canonical = stableStringify([
    payload.action,
    payload.entityType,
    payload.entityId,
    payload.actorUserId,
    payload.impersonatorUserId,
    payload.reason,
    payload.beforeSummary ?? null,
    payload.afterSummary ?? null,
    payload.ip,
    payload.terminalId,
    payload.occurredAt,
  ]);
  return createHash("sha256")
    .update(`${tenantId}\n${prevHash ?? ""}\n${canonical}`)
    .digest("hex");
}

/**
 * Append one audit row inside the caller's tenant transaction. Takes a per-
 * tenant advisory lock for the duration of the transaction so concurrent
 * requests append to the chain in a serialised order (the lock releases on
 * commit/rollback). Returns the new row's id, hash and row_version.
 */
export async function record(
  tx: TenantTx,
  tenantId: string,
  input: AuditInput,
): Promise<{ id: string; hash: string; rowVersion: string }> {
  // Serialise chain appends for this tenant within the transaction.
  await tx`select pg_advisory_xact_lock(hashtext(${tenantId}))`;

  const prevRows = (await tx`
    select hash from audit_log order by row_version desc limit 1
  `) as unknown as { hash: string }[];
  const prevHash = prevRows[0]?.hash ?? null;

  const occurredAt = new Date();
  const payload = {
    action: input.action,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    actorUserId: input.actorUserId ?? null,
    impersonatorUserId: input.impersonatorUserId ?? null,
    reason: input.reason ?? null,
    beforeSummary: input.beforeSummary ?? null,
    afterSummary: input.afterSummary ?? null,
    ip: input.ip ?? null,
    terminalId: input.terminalId ?? null,
    occurredAt: occurredAt.toISOString(),
  };
  const hash = computeAuditHash(tenantId, prevHash, payload);

  const rows = (await tx`
    insert into audit_log (
      tenant_id, action, entity_type, entity_id, actor_user_id, impersonator_user_id,
      reason, before_summary, after_summary, ip, terminal_id, occurred_at, prev_hash, hash
    )
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${payload.action}, ${payload.entityType}, ${payload.entityId}, ${payload.actorUserId},
      ${payload.impersonatorUserId}, ${payload.reason},
      ${payload.beforeSummary === null ? null : tx.json(payload.beforeSummary as never)},
      ${payload.afterSummary === null ? null : tx.json(payload.afterSummary as never)},
      ${payload.ip}, ${payload.terminalId}, ${occurredAt}, ${prevHash}, ${hash}
    )
    returning id, row_version
  `) as unknown as { id: string; row_version: string }[];

  const row = rows[0];
  return { id: row?.id as string, hash, rowVersion: String(row?.row_version) };
}

type AuditDbRow = {
  id: string;
  row_version: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  actor_user_id: string | null;
  impersonator_user_id: string | null;
  reason: string | null;
  before_summary: unknown;
  after_summary: unknown;
  ip: string | null;
  terminal_id: string | null;
  occurred_at: Date;
  prev_hash: string | null;
  hash: string;
};

function toEntry(row: AuditDbRow): AuditEntry {
  return {
    id: row.id,
    rowVersion: String(row.row_version),
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actorUserId: row.actor_user_id,
    impersonatorUserId: row.impersonator_user_id,
    reason: row.reason,
    ip: row.ip,
    terminalId: row.terminal_id,
    occurredAt: new Date(row.occurred_at).toISOString(),
    hash: row.hash,
    prevHash: row.prev_hash,
  };
}

/** Query the audit log (newest first), with optional filters and a row_version cursor. */
export async function query(
  tx: TenantTx,
  filter: AuditQuery,
): Promise<{ entries: AuditEntry[]; nextCursor: string | null }> {
  const limit = filter.limit ?? 100;
  const rows = (await tx`
    select id, row_version, action, entity_type, entity_id, actor_user_id,
           impersonator_user_id, reason, before_summary, after_summary, ip,
           terminal_id, occurred_at, prev_hash, hash
    from audit_log
    where (${filter.action ?? null}::text is null or action = ${filter.action ?? null})
      and (${filter.entityType ?? null}::text is null or entity_type = ${filter.entityType ?? null})
      and (${filter.entityId ?? null}::text is null or entity_id = ${filter.entityId ?? null})
      and (${filter.actorUserId ?? null}::text is null or actor_user_id = ${filter.actorUserId ?? null})
      and (${filter.from ?? null}::timestamptz is null or occurred_at >= ${filter.from ?? null}::timestamptz)
      and (${filter.to ?? null}::timestamptz is null or occurred_at <= ${filter.to ?? null}::timestamptz)
      and (${filter.beforeRowVersion ?? null}::bigint is null
           or row_version < ${filter.beforeRowVersion ?? null}::bigint)
    order by row_version desc
    limit ${limit}
  `) as unknown as AuditDbRow[];

  const entries = rows.map(toEntry);
  const nextCursor =
    entries.length === limit ? (entries[entries.length - 1]?.rowVersion ?? null) : null;
  return { entries, nextCursor };
}

/**
 * Recompute the per-tenant hash chain and report the first break. Walks every
 * row in row_version order, recomputing each hash from its fields and the
 * running previous hash; a mismatch (edited field) or a broken `prev_hash` link
 * (a deleted row) fails the check. This is the verification job of the
 * acceptance criterion — the app role cannot mutate the log, so a break means
 * out-of-band tampering.
 */
export async function verifyChain(
  tx: TenantTx,
): Promise<{ ok: boolean; checked: number; brokenAtRowVersion: string | null }> {
  const rows = (await tx`
    select id, row_version, action, entity_type, entity_id, actor_user_id,
           impersonator_user_id, reason, before_summary, after_summary, ip,
           terminal_id, occurred_at, prev_hash, hash
    from audit_log
    order by row_version asc
  `) as unknown as AuditDbRow[];

  const tenantId = await tenantIdOf(tx);
  let prevHash: string | null = null;
  for (const row of rows) {
    if ((row.prev_hash ?? null) !== prevHash) {
      return { ok: false, checked: rows.length, brokenAtRowVersion: String(row.row_version) };
    }
    const expected = computeAuditHash(tenantId, prevHash, {
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      actorUserId: row.actor_user_id,
      impersonatorUserId: row.impersonator_user_id,
      reason: row.reason,
      beforeSummary: row.before_summary ?? null,
      afterSummary: row.after_summary ?? null,
      ip: row.ip,
      terminalId: row.terminal_id,
      occurredAt: new Date(row.occurred_at).toISOString(),
    });
    if (expected !== row.hash) {
      return { ok: false, checked: rows.length, brokenAtRowVersion: String(row.row_version) };
    }
    prevHash = row.hash;
  }
  return { ok: true, checked: rows.length, brokenAtRowVersion: null };
}

/** The tenant id this transaction is scoped to (from the RLS GUC). */
async function tenantIdOf(tx: TenantTx): Promise<string> {
  const rows = (await tx`
    select nullif(current_setting('app.tenant_id', true), '')::uuid as tenant_id
  `) as unknown as { tenant_id: string }[];
  return rows[0]?.tenant_id as string;
}
