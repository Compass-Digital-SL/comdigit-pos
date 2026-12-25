import type { NextRequest } from "next/server";
import { apiInternalUrl } from "../../../lib/api";
import { LOCATION_COOKIE, LOCATION_HEADER } from "../../../lib/constants";

/**
 * Back-end-for-front-end proxy. The browser (SDK + auth forms) calls
 * `/bff/<path>`; this forwards to the backend API at `<API_INTERNAL_URL>/<path>`,
 * passing the request cookie up and the response `Set-Cookie` back down. Keeping
 * the browser same-origin means Better Auth's `SameSite=Lax` session cookie is
 * sent on every request and the strict CSP needs no cross-origin `connect-src`.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Hop-by-hop and length headers must not be copied across the proxy. On the
// request we also drop the browser's own Origin/Referer (they name the admin
// origin, which the backend's Better Auth CSRF check would reject — we set
// Origin to the backend's own origin below). On the response we drop
// content-encoding: undici's fetch has already decompressed `upstream.body`, so
// forwarding the header would make the browser try to decode plain bytes.
// `x-user-id` / `x-deny-permissions` are API test seams a browser never sends;
// dropping them is a second layer, since the API ignores the former by itself.
const REQ_STRIPPED = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "origin",
  "referer",
  "x-user-id",
  "x-deny-permissions",
]);
const RES_STRIPPED = new Set([
  "connection",
  "content-length",
  "transfer-encoding",
  "content-encoding",
]);

async function proxy(request: NextRequest, path: string[]): Promise<Response> {
  const backend = apiInternalUrl();
  const target = `${backend}/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!REQ_STRIPPED.has(key.toLowerCase())) headers.set(key, value);
  });
  // Present the request to the backend as same-origin so Better Auth's
  // origin/CSRF check passes regardless of the admin app's public origin.
  headers.set("origin", backend);
  // Translate the active-location cookie into the header the backend reads.
  const locationId = request.cookies.get(LOCATION_COOKIE)?.value;
  if (locationId) headers.set(LOCATION_HEADER, locationId);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await fetch(target, {
    method: request.method,
    headers,
    ...(hasBody ? { body: await request.arrayBuffer() } : {}),
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return; // handled below
    if (!RES_STRIPPED.has(key.toLowerCase())) responseHeaders.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) {
    responseHeaders.append("set-cookie", cookie);
  }

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

type Ctx = { params: Promise<{ path: string[] }> };

async function handle(request: NextRequest, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  return proxy(request, path ?? []);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
