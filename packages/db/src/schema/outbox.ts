import { index, integer, jsonb, text, timestamp } from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * Transactional outbox (overview.md request flow step 5, ADR-0002). A module
 * writes an outbox row in the **same transaction** as the state change; the
 * worker's dispatcher reads pending rows and delivers them exactly once (via an
 * idempotent consumer). Because it is a {@link tenantTable}, rows are RLS-scoped
 * to their tenant and the dispatcher reads them under the tenant's GUC.
 *
 * Not append-only: the dispatcher flips `status` pending → dispatched.
 */
export const outbox = tenantTable(
  "outbox",
  {
    /** Event topic, e.g. `sale.completed`, `receipt.requested`. */
    topic: text("topic").notNull(),
    /** Event payload. Must contain no secrets or PII beyond what the consumer needs. */
    payload: jsonb("payload").notNull().default({}),
    /** `pending` | `dispatched`. */
    status: text("status").notNull().default("pending"),
    /** Delivery attempts, for backoff/observability. */
    attempts: integer("attempts").notNull().default(0),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  },
  {
    extra: (self) => [
      // Pending-row scan leads with tenant_id (ADR-0005), then status.
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("outbox_tenant_status_idx").on(self.tenantId!, self.status!, self.createdAt!),
    ],
  },
);
