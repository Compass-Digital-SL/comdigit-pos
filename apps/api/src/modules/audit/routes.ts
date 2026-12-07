import { AuditQuery, AuditQueryResponse, AuditVerifyResponse } from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import { query, verifyChain } from "./service.js";

/**
 * The `audit` module's routes (T09): read the append-only audit log and run the
 * hash-chain verification job. Both require `audit.read` (a sensitive, privileged
 * permission). Writing to the log is not a route — later tasks append through
 * the `record()` helper inside their own transaction.
 */

const queryAuditRoute = defineRoute({
  method: "GET",
  url: "/audit",
  module: "audit",
  permission: "audit.read",
  rateClass: "read",
  summary: "Query the audit log (newest first, paged by row_version cursor).",
  schema: { query: AuditQuery, response: AuditQueryResponse },
  handler: async (ctx, input) => query(ctx.tx, input.query),
});

const verifyAuditRoute = defineRoute({
  method: "GET",
  url: "/audit/verify",
  module: "audit",
  permission: "audit.read",
  rateClass: "read",
  summary: "Verify the per-tenant audit hash chain (tamper detection).",
  schema: { response: AuditVerifyResponse },
  handler: async (ctx) => verifyChain(ctx.tx),
});

export const auditRoutes: AnyRouteDef[] = [queryAuditRoute, verifyAuditRoute] as AnyRouteDef[];
