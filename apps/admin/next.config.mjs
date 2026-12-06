/**
 * Next.js config for the COMDIGIT POS admin shell (T11b).
 *
 * - `transpilePackages`: the workspace packages are shipped as source/ESM; let
 *   Next transpile them rather than require a prebuilt browser bundle.
 * - Security headers that do not depend on the per-request CSP nonce live here;
 *   the strict, nonce-based `Content-Security-Policy` is set per request in
 *   `src/middleware.ts` (see docs/architecture/security.md).
 * - No `next/font/google`: fonts are self-hosted/system so the shell builds and
 *   runs fully offline and needs no third-party `connect-src`/`font-src`.
 */

import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Type safety is enforced by the workspace `typecheck` task
  // (`tsc -p tsconfig.json --noEmit`, part of `pnpm verify`), which uses the
  // repo-pinned TypeScript; Next's own in-build check is turned off so there is
  // one authoritative type pass with one config. Linting is Biome, not ESLint.
  typescript: { ignoreBuildErrors: true },
  transpilePackages: ["@comdigit/ui", "@comdigit/sdk", "@comdigit/i18n", "@comdigit/contracts"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
