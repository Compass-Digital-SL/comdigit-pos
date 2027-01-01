import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { PROBLEM_CONTENT_TYPE, RateLimitedError } from "../errors.js";
import { RATE_CLASSES, type RateClass } from "../registry/rate-classes.js";

/**
 * Per-route rate limiting (security.md rate-limit classes). The plugin is
 * registered with `global: false`; each registered route attaches its class's
 * concrete config via {@link rateLimitConfigFor}. The 429 body is an RFC 9457
 * problem document, consistent with every other error.
 */
export const rateLimitPlugin = fp(
  async (app: FastifyInstance) => {
    await app.register(rateLimit, {
      global: false,
      // The plugin throws whatever this returns, so it must be an `ApiError` for
      // the error handler to map it to a 429 rather than a generic 500.
      errorResponseBuilder: (_req, context) =>
        new RateLimitedError(`Rate limit exceeded; retry after ${context.after}.`),
    });

    // Ensure the 429 carries the problem+json content type.
    app.addHook("onSend", async (_req, reply, payload) => {
      if (reply.statusCode === 429) reply.header("content-type", PROBLEM_CONTENT_TYPE);
      return payload;
    });
  },
  { name: "rate-limit" },
);

/** Translate a route's rate class into a `@fastify/rate-limit` route config. */
export function rateLimitConfigFor(rateClass: RateClass) {
  const { max, windowMs } = RATE_CLASSES[rateClass];
  return { max, timeWindow: windowMs };
}
