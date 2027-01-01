import {
  CardItemResponse,
  ListCashMovementsQuery,
  ListCashMovementsResponse,
  ListShiftsQuery,
  ListShiftsResponse,
  ResolveCardItemBody,
  ShiftParams,
  ShiftResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * Back-office shift routes (T25). Terminals write shifts through sync commands, so
 * the one write here is resolving a card settlement item. Gated by `pos-core`, the
 * licensable module that owns the POS `shift` feature.
 */

const READ = { module: "pos-core", permission: "shift.read", rateClass: "read" } as const;

const routes: AnyRouteDef[] = [
  defineRoute({
    method: "GET",
    url: "/shifts",
    ...READ,
    summary: "List shifts, newest first; `review` narrows to cash variances or open card items.",
    schema: { query: ListShiftsQuery, response: ListShiftsResponse },
    handler: async (ctx, i) => svc.listShifts(ctx, i.query),
  }),
  defineRoute({
    method: "GET",
    url: "/shifts/cash-movements",
    ...READ,
    summary: "The cash ledger; `kind=no_sale` is the loss-prevention list.",
    schema: { query: ListCashMovementsQuery, response: ListCashMovementsResponse },
    handler: async (ctx, i) => svc.listCashMovements(ctx, i.query),
  }),
  defineRoute({
    method: "GET",
    url: "/shifts/:id",
    ...READ,
    summary: "A shift with its Z report (a live X while open), count and card settlement.",
    schema: { params: ShiftParams, response: ShiftResponse },
    handler: async (ctx, i) => ({ shift: await svc.getShift(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/shifts/card-items/:id/resolve",
    module: "pos-core",
    permission: "cash.reconcile",
    rateClass: "write",
    summary: "Resolve an unmatched or uncertain card transaction (audited).",
    schema: { params: ShiftParams, body: ResolveCardItemBody, response: CardItemResponse },
    handler: async (ctx, i) => ({ item: await svc.resolveCardItem(ctx, i.params.id, i.body) }),
  }),
];

export const shiftsRoutes: AnyRouteDef[] = routes;
