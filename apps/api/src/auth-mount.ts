import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import type { Auth } from "./modules/identity/auth.js";

/**
 * Mount Better Auth's request handler at `<basePath>/*` (default `/api/auth/*`).
 * This is the one set of routes NOT declared through the registry — Better Auth
 * owns its own routing and its own per-path login rate limiting / lockout (see
 * `createAuth`: strict `customRules` on the sign-in and reset paths). The thin
 * registry routes in the `identity` module (`/identity/*`) carry the `auth`
 * rate class; this catch-all defers throttling to Better Auth so the two
 * limiters never both try to answer the same request.
 *
 * Fastify has already parsed the JSON body, so a web-standard `Request` is
 * reconstructed from it and passed to `auth.handler`; the handler's `Response`
 * (status, headers, Set-Cookie list, body) is copied back onto the reply. The
 * CSRF/origin checks are Better Auth's own (advanced.disableCSRFCheck stays off).
 */
export function registerAuthRoutes(app: FastifyInstance, auth: Auth, config: AppConfig): void {
  app.route({
    method: ["GET", "POST"],
    url: `${config.auth.basePath}/*`,
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(request.headers)) {
        if (value === undefined) continue;
        headers.append(key, Array.isArray(value) ? value.join(",") : value);
      }

      const origin = `${request.protocol}://${request.headers.host ?? "localhost"}`;
      const url = new URL(request.url, origin);

      const hasBody = request.method !== "GET" && request.method !== "HEAD";
      const init: RequestInit = { method: request.method, headers };
      if (hasBody && request.body !== undefined) {
        init.body = JSON.stringify(request.body);
      }
      const webRequest = new Request(url.toString(), init);

      let response: Response;
      try {
        response = await auth.handler(webRequest);
      } catch (err) {
        // Better Auth can throw (not return) on some paths — a web `Response` or
        // a better-call `APIError` ({ statusCode, body, headers }). Translate
        // either to a reply rather than surfacing a 500.
        if (err instanceof Response) {
          response = err;
        } else {
          const e = err as {
            statusCode?: unknown;
            status?: unknown;
            body?: unknown;
            headers?: unknown;
          };
          const code =
            typeof e.statusCode === "number"
              ? e.statusCode
              : typeof e.status === "number"
                ? e.status
                : undefined;
          if (code === undefined) throw err;
          reply.status(code);
          if (e.headers instanceof Headers) {
            e.headers.forEach((value, key) => {
              if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
            });
          }
          reply.send(typeof e.body === "string" ? e.body : JSON.stringify(e.body ?? {}));
          return;
        }
      }

      reply.status(response.status);
      const setCookies = response.headers.getSetCookie?.() ?? [];
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      if (setCookies.length > 0) reply.header("set-cookie", setCookies);

      const text = await response.text();
      // Hand the body back verbatim (Better Auth has already serialized JSON).
      reply.send(text.length > 0 ? text : null);
    },
  });
}
