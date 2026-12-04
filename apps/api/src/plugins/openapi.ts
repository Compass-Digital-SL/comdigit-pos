import swagger from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { jsonSchemaTransform } from "fastify-type-provider-zod";

/**
 * OpenAPI generation from the Zod route schemas (overview.md, deliverables).
 * `@fastify/swagger` + `fastify-type-provider-zod`'s `jsonSchemaTransform` turn
 * each route's Zod `body`/`query`/`params`/`response` into an OpenAPI 3.1
 * document. `packages/sdk` is generated from the emitted spec (openapi-emit.ts);
 * the SDK grows as modules add routes.
 */
export const openapiPlugin = fp(
  async (app: FastifyInstance) => {
    await app.register(swagger, {
      openapi: {
        openapi: "3.1.0",
        info: {
          title: "COMDIGIT POS API",
          description: "Modular-monolith API (ADR-0002). Routes declared via the route registry.",
          version: "0.1.0",
        },
        tags: [{ name: "example", description: "Example module (the route pattern)." }],
      },
      transform: jsonSchemaTransform,
    });

    // Serve the generated spec. Infrastructure route (not tenant-scoped).
    app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  },
  { name: "openapi" },
);
