import { type NextRequest, NextResponse } from "next/server";
import { buildCsp, generateNonce } from "./lib/csp";

/**
 * Per-request strict CSP (nonce). The nonce is threaded to the app through the
 * `x-nonce` request header; Next.js also reads it back out of the response's
 * `Content-Security-Policy` to stamp its own scripts. Static assets and the BFF
 * proxy route are skipped (they serve no HTML that runs scripts).
 *
 * This is Next 16's `proxy` convention (the former `middleware`).
 */
export function proxy(request: NextRequest): NextResponse {
  const nonce = generateNonce();
  const csp = buildCsp(nonce, { development: process.env.NODE_ENV === "development" });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  // Everything except Next internals, the BFF proxy route and static files.
  matcher: [
    "/((?!_next/static|_next/image|bff/|favicon.ico|manifest.webmanifest|icon.svg|sw.js).*)",
  ],
};
