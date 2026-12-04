import { text } from "drizzle-orm/pg-core";
import { money, tenantTable } from "./_helpers.js";

/**
 * A sample append-only ledger, proving the `appendOnly` path: the `app_<slug>`
 * role gets INSERT + SELECT only — UPDATE and DELETE are revoked. Real ledgers
 * (stock_movements, cash_movements, customer_credit_ledger, loyalty_ledger,
 * audit_log) arrive in their own tasks and use the same helper.
 */
export const exampleLedger = tenantTable(
  "example_ledger",
  {
    kind: text("kind").notNull(),
    amount: money("amount"),
    memo: text("memo"),
  },
  { appendOnly: true },
);
