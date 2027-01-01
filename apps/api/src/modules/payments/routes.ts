import { ListCardTendersQuery, ListCardTendersResponse } from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `payments` module's read routes (T23). The card-tender review queue
 * (ADR-0011): list card tenders by state — the `uncertain` ones feed the
 * shift-close reconciliation (T25). Requires `sales.read`; location-scoped in the
 * service. Card tenders are written during sale ingestion and resolved by the
 * `card.tender_uncertain_resolve` command, so there is no write route here.
 */

const READ = { module: "payments", permission: "sales.read", rateClass: "read" } as const;

const routes: AnyRouteDef[] = [
  defineRoute({
    method: "GET",
    url: "/payments/card-tenders",
    ...READ,
    summary: "List card tenders by state (uncertain queue for EOD reconciliation; ADR-0011).",
    schema: { query: ListCardTendersQuery, response: ListCardTendersResponse },
    handler: async (ctx, i) => ({
      cardTenders: await svc.listCardTenders(ctx, {
        state: i.query.state,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
    }),
  }),
];

export const paymentsRoutes: AnyRouteDef[] = routes;
