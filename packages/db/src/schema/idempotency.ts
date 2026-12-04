import { integer, jsonb, text, unique } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * Idempotency-Key store (security/reliability: a replayed POST must return the
 * stored response without re-executing). A row is created `pending` when a
 * keyed POST starts and flipped to `completed` with the captured response in
 * the same transaction as the side effects, so a retry sees either the
 * committed result (replay) or nothing (the first attempt rolled back).
 *
 * Tenant-scoped (RLS) and unique on `(tenant_id, idempotency_key)`.
 */
export const idempotencyKeys = tenantTable(
  "idempotency_keys",
  {
    idempotencyKey: text("idempotency_key").notNull(),
    /** Hash of method+url+body — a key reused with a different request is rejected. */
    requestHash: text("request_hash").notNull(),
    /** `pending` | `completed`. */
    status: text("status").notNull().default("pending"),
    responseStatus: integer("response_status"),
    responseBody: jsonb("response_body"),
    method: text("method").notNull(),
    url: text("url").notNull(),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("idempotency_keys_tenant_key_uq").on(self.tenantId!, self.idempotencyKey!),
    ],
  },
);
