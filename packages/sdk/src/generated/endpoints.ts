// AUTO-GENERATED from packages/sdk/openapi.json by scripts/generate.mjs.
// Do not edit by hand — run `pnpm --filter @comdigit/sdk generate`.

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiEndpoint {
  operationId: string;
  method: HttpMethod;
  path: string;
  summary?: string;
}

export const endpoints = [
  { operationId: "get_example_items_id", method: "GET", path: "/example/items/{id}", summary: "Get one example item by id." },
  { operationId: "get_example_items", method: "GET", path: "/example/items", summary: "List example items for the tenant." },
  { operationId: "post_example_items", method: "POST", path: "/example/items", summary: "Create an example item (supports Idempotency-Key; emits an outbox event)." },
] as const satisfies readonly ApiEndpoint[];

export type EndpointOperationId = (typeof endpoints)[number]["operationId"];

