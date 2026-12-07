import { jsonb, text, timestamp } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * The `audit` module schema (T09): the append-only audit log. Registered with
 * `appendOnly: true`, so the app_<slug> role gets SELECT + INSERT only — UPDATE
 * and DELETE are revoked (acceptance T09; ADR-0016). Tamper evidence is a
 * per-tenant hash chain computed by the audit helper (apps/api audit.record):
 * each row's `hash` covers its fields plus the previous row's `hash`, and rows
 * are ordered by `row_version` (the per-DB monotonic sequence). The source of
 * truth for the DDL is migrations/0006_access_audit.sql.
 */
export const auditLog = tenantTable(
  "audit_log",
  {
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    actorUserId: text("actor_user_id"),
    impersonatorUserId: text("impersonator_user_id"),
    reason: text("reason"),
    beforeSummary: jsonb("before_summary"),
    afterSummary: jsonb("after_summary"),
    ip: text("ip"),
    terminalId: text("terminal_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    prevHash: text("prev_hash"),
    hash: text("hash").notNull(),
  },
  { appendOnly: true },
);
