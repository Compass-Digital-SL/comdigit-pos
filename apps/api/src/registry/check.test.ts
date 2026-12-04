import { describe, expect, it } from "vitest";
import { z } from "zod";
import { allRoutes } from "../routes.js";
import { checkRoutes } from "./check.js";
import { type AnyRouteDef, defineRoute } from "./define-route.js";

/**
 * `routes:check` is the CI gate for the route-registry contract. These tests
 * prove a route missing a permission or a response schema (or with a bad rate
 * class, or a duplicate) fails the check, and that the real route set passes.
 */

const good = defineRoute({
  method: "GET",
  url: "/ok",
  module: "example",
  permission: "example.read",
  rateClass: "read",
  schema: { response: z.object({ ok: z.boolean() }) },
  handler: async () => ({ ok: true }),
}) as AnyRouteDef;

describe("checkRoutes", () => {
  it("passes a well-formed route", () => {
    expect(checkRoutes([good])).toEqual([]);
  });

  it("fails a route with no permission", () => {
    const bad = { ...good, permission: "" } as AnyRouteDef;
    const problems = checkRoutes([bad]);
    expect(problems.some((p) => p.message.includes("permission"))).toBe(true);
  });

  it("fails a route with no response schema", () => {
    const bad = { ...good, schema: {} } as unknown as AnyRouteDef;
    const problems = checkRoutes([bad]);
    expect(problems.some((p) => p.message.includes("response schema"))).toBe(true);
  });

  it("fails a route with an unknown rate class", () => {
    const bad = { ...good, rateClass: "nope" } as unknown as AnyRouteDef;
    const problems = checkRoutes([bad]);
    expect(problems.some((p) => p.message.includes("rateClass"))).toBe(true);
  });

  it("fails a missing module", () => {
    const bad = { ...good, module: "   " } as AnyRouteDef;
    expect(checkRoutes([bad]).some((p) => p.message.includes("module"))).toBe(true);
  });

  it("detects duplicate method+url", () => {
    const problems = checkRoutes([good, { ...good }]);
    expect(problems.some((p) => p.message.includes("duplicate"))).toBe(true);
  });

  it("the real route registry is valid", () => {
    expect(checkRoutes(allRoutes)).toEqual([]);
  });
});
