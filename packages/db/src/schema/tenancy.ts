import { boolean, jsonb, pgEnum, text, uuid } from "drizzle-orm/pg-core";
import { currency, tenantTable } from "./_helpers.js";

/**
 * The `tenancy` module schema (T08): tenants, locations, terminals and
 * memberships. Each is built with {@link tenantTable}, so it inherits the
 * standard columns and is registered for FORCE RLS + the row_version trigger +
 * per-role grants (applied by migrate()). The CREATE TABLE DDL — the source of
 * truth — lives in migrations/0005_tenancy.sql; these definitions mirror it for
 * typed access and, crucially, to register the tables with the isolation suite.
 *
 * The enum value sets mirror the Postgres enums created in 0005_tenancy.sql.
 */

export const terminalKind = pgEnum("terminal_kind", ["desktop", "phone", "pwa"]);
export const terminalStatus = pgEnum("terminal_status", ["pending", "active", "revoked"]);
export const membershipStatus = pgEnum("membership_status", ["pending", "active", "revoked"]);

/**
 * A business. A tenant's own id *is* its tenant_id (self-tenancy): the RLS
 * policy keys on tenant_id, so a tenant transaction sees only its own row.
 */
export const tenants = tenantTable("tenants", {
  name: text("name").notNull(),
  legalName: text("legal_name"),
  tin: text("tin"),
  vatRegistered: boolean("vat_registered").notNull().default(false),
  timezone: text("timezone").notNull().default("Asia/Colombo"),
  currency: currency(),
  settings: jsonb("settings"),
});

/** A physical or logical selling location within a tenant. */
export const locations = tenantTable("locations", {
  code: text("code").notNull(),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  receiptPrefix: text("receipt_prefix").notNull(),
});

/** A POS device at a location (desktop, phone or PWA), with an enrolment state. */
export const terminals = tenantTable("terminals", {
  locationId: uuid("location_id").notNull(),
  kind: terminalKind("kind").notNull(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  status: terminalStatus("status").notNull().default("pending"),
});

/** A staff user's membership of a tenant, with an optional default location. */
export const memberships = tenantTable("memberships", {
  userId: text("user_id").notNull(),
  defaultLocationId: uuid("default_location_id"),
  status: membershipStatus("status").notNull().default("pending"),
});
