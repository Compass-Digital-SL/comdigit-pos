import { z } from "zod";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import {
  CreateExampleItem,
  CreateExampleItemResponse,
  ExampleItemParams,
  GetExampleItemResponse,
  ListExampleItemsResponse,
} from "./schemas.js";
import { createItem, EXAMPLE_ITEM_CREATED, getItem, listItems } from "./service.js";

/**
 * The example module's routes — the pattern every module copies. Each route
 * declares module, permission, rateClass and request/response schemas, so it
 * passes `routes:check`. Permissions are declared now and enforced by T09.
 */

const listRoute = defineRoute({
  method: "GET",
  url: "/example/items",
  module: "example",
  permission: "example.item.read",
  rateClass: "read",
  summary: "List example items for the tenant.",
  schema: { query: z.object({}).optional(), response: ListExampleItemsResponse },
  handler: async (ctx) => ({ items: await listItems(ctx.tx) }),
});

const getRoute = defineRoute({
  method: "GET",
  url: "/example/items/:id",
  module: "example",
  permission: "example.item.read",
  rateClass: "read",
  summary: "Get one example item by id.",
  schema: { params: ExampleItemParams, response: GetExampleItemResponse },
  handler: async (ctx, input) => ({ item: await getItem(ctx.tx, input.params.id) }),
});

const createRoute = defineRoute({
  method: "POST",
  url: "/example/items",
  module: "example",
  permission: "example.item.write",
  rateClass: "write",
  summary: "Create an example item (supports Idempotency-Key; emits an outbox event).",
  schema: { body: CreateExampleItem, response: CreateExampleItemResponse },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    const item = await createItem(ctx.tx, input.body);
    return { item, event: { topic: EXAMPLE_ITEM_CREATED } };
  },
});

export const exampleRoutes: AnyRouteDef[] = [listRoute, getRoute, createRoute] as AnyRouteDef[];
