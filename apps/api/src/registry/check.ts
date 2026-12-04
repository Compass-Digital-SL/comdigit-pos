import type { AnyRouteDef, HttpMethod } from "./define-route.js";
import { isRateClass } from "./rate-classes.js";

/**
 * `routes:check` validation. The CI step (`pnpm --filter api routes:check`)
 * runs {@link checkRoutes} over every registered route and fails when any route
 * is missing its `module`, `permission`, `rateClass`, or request/response
 * schemas, or when two routes collide on method+url. This is the mechanical
 * enforcement of the route-registry contract (T03 wires it into CI; the unit
 * test `check.test.ts` and this CLI both run the same function).
 */

export interface RouteProblem {
  route: string;
  message: string;
}

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** A Zod schema at runtime quacks with a `safeParse` function. */
function isZodSchema(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { safeParse?: unknown }).safeParse === "function"
  );
}

function label(route: Partial<AnyRouteDef>): string {
  return `${route.method ?? "?"} ${route.url ?? "(no url)"}`;
}

export function checkRoutes(routes: readonly AnyRouteDef[]): RouteProblem[] {
  const problems: RouteProblem[] = [];
  const seen = new Map<string, number>();

  for (const route of routes) {
    const name = label(route);
    const add = (message: string) => problems.push({ route: name, message });

    if (!route.method || !METHODS.includes(route.method)) {
      add(`invalid or missing HTTP method (got ${JSON.stringify(route.method)})`);
    }
    if (typeof route.url !== "string" || !route.url.startsWith("/")) {
      add("url must be a string beginning with '/'");
    }
    if (typeof route.module !== "string" || route.module.trim() === "") {
      add("missing `module`");
    }
    if (typeof route.permission !== "string" || route.permission.trim() === "") {
      add("missing `permission`");
    }
    if (!isRateClass(route.rateClass)) {
      add(`invalid or missing rateClass (got ${JSON.stringify(route.rateClass)})`);
    }
    if (!route.schema || !isZodSchema(route.schema.response)) {
      add("missing response schema (`schema.response`)");
    }
    for (const part of ["body", "query", "params"] as const) {
      const schema = route.schema?.[part];
      if (schema !== undefined && !isZodSchema(schema)) {
        add(`\`schema.${part}\` is present but is not a Zod schema`);
      }
    }
    if (typeof route.handler !== "function") {
      add("missing handler");
    }

    if (route.method && typeof route.url === "string") {
      const key = `${route.method} ${route.url}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }

  for (const [key, count] of seen) {
    if (count > 1)
      problems.push({ route: key, message: `duplicate route declared ${count} times` });
  }

  return problems;
}

export function formatProblems(problems: readonly RouteProblem[]): string {
  return problems.map((p) => `  ✗ ${p.route}: ${p.message}`).join("\n");
}
