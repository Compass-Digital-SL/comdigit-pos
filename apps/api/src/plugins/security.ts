import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import csrf from "@fastify/csrf-protection";
import helmet from "@fastify/helmet";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import type { AppConfig } from "../config.js";

/**
 * Transport hardening (security.md: helmet headers, CORS allowlist, CSRF on
 * cookie-authenticated mutations). The strict web-app CSP lives with admin/pos
 * (T11/T21); here we set API-appropriate security headers, a strict CORS
 * allowlist, and register CSRF so cookie routes (added by T07) can require a
 * token.
 */
export const securityPlugin = fp(
  async (app: FastifyInstance, opts: { config: AppConfig }) => {
    const { config } = opts;

    await app.register(helmet, {
      // The API serves JSON, not HTML; a locked-down CSP is still cheap defence
      // in depth. Web-app CSPs (nonce-based) are owned by T11/T21.
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
        },
      },
      // HSTS is terminated at Cloudflare/Caddy (T06) but harmless to assert.
      hsts: { maxAge: 15_552_000, includeSubDomains: true },
      referrerPolicy: { policy: "no-referrer" },
    });

    await app.register(cors, {
      // Empty allowlist => no cross-origin requests are permitted (same-origin
      // only). A configured list is matched exactly.
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    });

    await app.register(cookie, {
      secret: config.cookieSecret,
      parseOptions: { httpOnly: true, secure: config.isProduction, sameSite: "lax" },
    });

    // CSRF protection is available for cookie-authenticated mutations. T07 opts
    // its cookie routes in via `onRequest: app.csrfProtection`; token/header
    // routes (device tokens, T20) do not need it.
    await app.register(csrf, {
      cookieOpts: { signed: true, httpOnly: true, secure: config.isProduction, sameSite: "lax" },
    });
  },
  { name: "security" },
);
