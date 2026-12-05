import { boolean, integer, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * The `access` module schema (T09): roles, the permission keys they grant, the
 * per-user role assignments (optionally location-scoped) and the single-use
 * manager override tokens. Each is built with {@link tenantTable}, so it
 * inherits FORCE RLS + the row_version trigger + per-role grants automatically.
 * The CREATE TABLE DDL — the source of truth — lives in
 * migrations/0006_access_audit.sql; these mirror it for typed access and to
 * register the tables with the isolation suite.
 */

/** A tenant's role: a system role or a custom one, with a discount ceiling (ppm). */
export const roles = tenantTable("roles", {
  key: text("key").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
  maxLinePpm: integer("max_line_ppm").notNull().default(0),
  maxOrderPpm: integer("max_order_ppm").notNull().default(0),
  maxLineAmountMinor: text("max_line_amount_minor"),
});

/** One granted permission key per row (resolved to a set in a single query). */
export const rolePermissions = tenantTable("role_permissions", {
  roleId: uuid("role_id").notNull(),
  permission: text("permission").notNull(),
});

/** A user's role within the tenant; `locationId` NULL = all locations. */
export const roleAssignments = tenantTable("role_assignments", {
  userId: text("user_id").notNull(),
  roleId: uuid("role_id").notNull(),
  locationId: uuid("location_id"),
});

/** A single-use, short-TTL manager override token (only its hash is stored). */
export const overrideTokens = tenantTable("override_tokens", {
  action: text("action").notNull(),
  contextHash: text("context_hash").notNull(),
  tokenHash: text("token_hash").notNull(),
  requestedBy: text("requested_by").notNull(),
  approvedBy: text("approved_by").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
});
