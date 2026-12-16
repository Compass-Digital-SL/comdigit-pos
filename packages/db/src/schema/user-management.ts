import { jsonb, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * The user-management schema (T12): email invitations, per-user POS PIN
 * material and the support-impersonation consent/session model. Each is built
 * with {@link tenantTable}, so it inherits FORCE RLS + the row_version trigger +
 * per-role grants automatically. The CREATE TABLE DDL — the source of truth —
 * lives in migrations/0008_user_management.sql; these mirror it for typed access
 * and to register the tables with the isolation suite.
 */

/** A pending email invitation to join the tenant with a role and location scope. */
export const invitations = tenantTable("invitations", {
  email: text("email").notNull(),
  name: text("name"),
  roleId: uuid("role_id").notNull(),
  /** JSON array of location uuids to scope the role to; NULL = all locations. */
  locationIds: jsonb("location_ids"),
  invitedBy: text("invited_by").notNull(),
  tokenHash: text("token_hash").notNull(),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  acceptedUserId: text("accepted_user_id"),
});

/** The server-side record of a user's POS PIN (argon2id hash; distributed per device at T20). */
export const userPins = tenantTable("user_pins", {
  userId: text("user_id").notNull(),
  pinHash: text("pin_hash").notNull(),
  status: text("status").notNull().default("active"),
  setBy: text("set_by"),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** A tenant owner/admin's time-boxed consent for support impersonation (≤ 4 h). */
export const impersonationGrants = tenantTable("impersonation_grants", {
  grantedBy: text("granted_by").notNull(),
  reason: text("reason"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** A platform-staff impersonation session started against an active grant. */
export const impersonationSessions = tenantTable("impersonation_sessions", {
  grantId: uuid("grant_id").notNull(),
  platformUserId: text("platform_user_id").notNull(),
  targetUserId: text("target_user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});
