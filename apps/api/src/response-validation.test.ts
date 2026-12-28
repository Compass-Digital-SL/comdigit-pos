import Fastify from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";

/**
 * Acceptance: responses are validated against their schema — a handler that
 * returns an extra field has it stripped (or the response fails). The Zod type
 * provider's serializer parses the payload with the response schema, so unknown
 * keys are dropped before the body is sent.
 */
describe("response schema validation", () => {
  it("strips a field the response schema does not declare", async () => {
    const app = Fastify();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);

    app.route({
      method: "GET",
      url: "/thing",
      schema: { response: { "2xx": z.object({ a: z.string() }) } },
      // Handler leaks an extra `secret` field that is not in the schema.
      handler: async () => ({ a: "ok", secret: "leak" }) as never,
    });

    const res = await app.inject({ method: "GET", url: "/thing" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ a: "ok" });
    expect(res.body).not.toContain("leak");
    await app.close();
    // Building a Fastify app can exceed the 5 s default when the full `verify`
    // run saturates the machine; the assertion itself is sub-second.
  }, 20_000);
});
