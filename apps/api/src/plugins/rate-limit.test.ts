import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BuiltApp, buildApp } from "../app.js";
import { RATE_CLASSES } from "../registry/rate-classes.js";
import { testConfig } from "../test-support.js";

/**
 * Regression: the limiter's error was not an `ApiError`, so the error handler
 * turned every exceeded registry-route limit into a generic 500. Runs the real
 * app; the empty body is rejected by validation, so no database is needed.
 */
describe("registry route rate limit", () => {
  let built: BuiltApp;

  // Building the app can exceed the default hook timeout on a saturated machine.
  beforeAll(async () => {
    built = await buildApp(
      testConfig("postgres://unused:unused@127.0.0.1:1/unused", { multiTenant: true }),
    );
  }, 30_000);

  afterAll(async () => {
    await built?.app.close();
  });

  it("answers 429 problem+json with retry-after once the limit is exceeded", async () => {
    const enrol = () =>
      built.app.inject({
        method: "POST",
        url: "/sync/v1/enrol",
        headers: { "x-tenant-id": uuidv7() },
        payload: {},
      });

    for (let i = 0; i < RATE_CLASSES.auth.max; i++) {
      expect((await enrol()).statusCode).toBe(400);
    }

    const res = await enrol();
    expect(res.statusCode).toBe(429);
    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
    const retryAfter = Number(res.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(RATE_CLASSES.auth.windowMs / 1000);
    expect(res.json()).toEqual({
      type: "https://errors.comdigit.pos/rate-limited",
      title: "Too Many Requests",
      status: 429,
      code: "rate-limited",
      detail: expect.stringContaining("retry after"),
      instance: res.headers["x-request-id"],
    });
  });
});
