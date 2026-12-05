import { boolean, jsonb, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/** The settings-override scope (mirrors the `settings_scope` enum in 0007). */
export const settingsScope = pgEnum("settings_scope", ["tenant", "location", "terminal"]);

/**
 * The licensing-and-settings schema (T10): the tenant's installed licence, its
 * module enablement choices and its settings overrides. Each is built with
 * {@link tenantTable}, so it inherits FORCE RLS + the row_version trigger +
 * per-role grants automatically. The CREATE TABLE DDL — the source of truth —
 * lives in migrations/0007_modules_licence_settings.sql; these mirror it for
 * typed access and to register the tables with the isolation suite.
 */

/** A tenant's installed signed licence (latest row_version = current). */
export const tenantLicences = tenantTable("tenant_licences", {
  customerId: text("customer_id").notNull(),
  instanceId: text("instance_id").notNull(),
  channel: text("channel").notNull(),
  payload: jsonb("payload").notNull(),
  signature: text("signature").notNull(),
  serviceUntil: timestamp("service_until", { withTimezone: true }).notNull(),
  hostingUntil: timestamp("hosting_until", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  installedBy: text("installed_by"),
});

/** A tenant's explicit on/off choice for a licensable module. */
export const tenantModules = tenantTable("tenant_modules", {
  moduleId: text("module_id").notNull(),
  enabled: boolean("enabled").notNull().default(true),
});

/** A stored settings override for a module at one scope (tenant/location/terminal). */
export const tenantSettings = tenantTable("tenant_settings", {
  moduleId: text("module_id").notNull(),
  scope: settingsScope("scope").notNull(),
  scopeId: uuid("scope_id"),
  values: jsonb("values").notNull().default({}),
});
