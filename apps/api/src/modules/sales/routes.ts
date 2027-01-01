import {
  ListReceiptGapsQuery,
  ListReceiptGapsResponse,
  ListReturnsQuery,
  ListReturnsResponse,
  ListSalesQuery,
  ListSalesResponse,
  ReturnParams,
  SaleParams,
  SaleResponse,
  SaleReturnResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `sales` module's read routes (T23). Sales are created only by the
 * `sale.complete` sync command (ingest.ts), so there is no write route; the back
 * office lists and inspects them (UI in T30) and reviews receipt-number gaps. All
 * reads require `sales.read` and are location-scoped in the service.
 */

const READ = { module: "sales", permission: "sales.read", rateClass: "read" } as const;

const routes: AnyRouteDef[] = [
  defineRoute({
    method: "GET",
    url: "/sales",
    ...READ,
    summary: "List sales (by terminal, location, business date and/or status).",
    schema: { query: ListSalesQuery, response: ListSalesResponse },
    handler: async (ctx, i) =>
      svc.listSales(ctx, {
        terminalId: i.query.terminalId,
        locationId: i.query.locationId,
        businessDate: i.query.businessDate,
        status: i.query.status,
        limit: i.query.limit ?? 50,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "GET",
    url: "/sales/receipt-gaps",
    ...READ,
    summary: "Receipt-number gaps per terminal (server-side detection; data-model Numbering).",
    schema: { query: ListReceiptGapsQuery, response: ListReceiptGapsResponse },
    handler: async (ctx, i) => ({ gaps: await svc.receiptGaps(ctx, i.query.terminalId) }),
  }),
  defineRoute({
    method: "GET",
    url: "/sale-returns",
    ...READ,
    summary: "List returns/reversals (by original sale, terminal, location, date, kind).",
    schema: { query: ListReturnsQuery, response: ListReturnsResponse },
    handler: async (ctx, i) =>
      svc.listReturns(ctx, {
        originalSaleId: i.query.originalSaleId,
        terminalId: i.query.terminalId,
        locationId: i.query.locationId,
        businessDate: i.query.businessDate,
        kind: i.query.kind,
        limit: i.query.limit ?? 50,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "GET",
    url: "/sale-returns/:id",
    ...READ,
    summary: "A return/reversal with its lines and refund tenders.",
    schema: { params: ReturnParams, response: SaleReturnResponse },
    handler: async (ctx, i) => ({ saleReturn: await svc.getSaleReturn(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "GET",
    url: "/sales/:id",
    ...READ,
    summary: "A sale with its lines and tenders (card safeguards included).",
    schema: { params: SaleParams, response: SaleResponse },
    handler: async (ctx, i) => ({ sale: await svc.getSale(ctx, i.params.id) }),
  }),
];

export const salesRoutes: AnyRouteDef[] = routes;
