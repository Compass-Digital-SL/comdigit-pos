import type { FastifyReply, FastifyRequest } from "fastify";
import type { ZodType, z } from "zod";
import type { TenantAccess, TenantTx } from "../db.js";
import type { RateClass } from "./rate-classes.js";

/**
 * The route registry (ADR-0016, overview.md "route registry"). Every API route
 * is declared with {@link defineRoute}, which forces each route to carry its
 * `module`, `permission`, `rateClass` and Zod `body`/`query`/`params`/`response`
 * schemas. `routes:check` (see check.ts) fails CI for any route missing one of
 * these, so the contract is enforced mechanically, not by review.
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RouteSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
  /** Response schema is mandatory — responses are validated (no data leaks). */
  response: ZodType;
}

/** Everything a handler is given: the tenant-scoped tx plus request identity. */
export interface RouteContext {
  tx: TenantTx;
  tenantId: string;
  /** The acting user. Under support impersonation this is the *target* user. */
  userId: string | undefined;
  /**
   * The Compass platform user impersonating {@link userId} on this request, or
   * undefined when not impersonating (T12). Audited on every sensitive action so
   * the log shows both identities.
   */
  impersonatorUserId: string | undefined;
  locationId: string | undefined;
  /** The route's declared permission: what the location helpers check against. */
  permission: string;
  /** Resolved RBAC access (T09); undefined only on a `public` route called without a session. */
  access: TenantAccess | undefined;
  request: FastifyRequest;
  reply: FastifyReply;
}

type Infer<T> = T extends ZodType ? z.infer<T> : undefined;

export interface RouteInput<S extends RouteSchemas> {
  body: Infer<S["body"]>;
  query: Infer<S["query"]>;
  params: Infer<S["params"]>;
}

export interface RouteDef<S extends RouteSchemas = RouteSchemas> {
  method: HttpMethod;
  url: string;
  /** Bounded context that owns this route (ADR-0002). */
  module: string;
  /** Permission string checked by the guard (T09). */
  permission: string;
  /**
   * Callable without a session. Omit it: routes need a signed-in user by default.
   * Adding one is a security decision, pinned by `require-session.integration.test.ts`.
   */
  public?: boolean;
  rateClass: RateClass;
  /**
   * Optional per-route body size limit (bytes), overriding the app default. Used
   * by the onboarding import upload (T16), which accepts large files; omitted
   * everywhere else, so the app-wide limit applies.
   */
  bodyLimit?: number;
  summary?: string;
  description?: string;
  schema: S;
  handler: (ctx: RouteContext, input: RouteInput<S>) => Promise<z.infer<S["response"]>>;
}

/**
 * Declare a route. This is purely a typed identity function — it returns the
 * definition so a module can collect its routes into an array. The type
 * parameters flow the Zod schemas into the handler's `input` and return type.
 */
export function defineRoute<S extends RouteSchemas>(def: RouteDef<S>): RouteDef<S> {
  return def;
}

/** Erase the generic so heterogeneous routes can live in one array. */
export type AnyRouteDef = RouteDef<RouteSchemas>;
