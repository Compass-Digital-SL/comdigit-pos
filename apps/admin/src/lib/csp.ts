/**
 * Strict, nonce-based Content-Security-Policy for the admin shell
 * (CLAUDE.md §3 security, docs/architecture/security.md "nonce CSP for web apps").
 *
 * `script-src` allows only `'self'`, the per-request nonce and `'strict-dynamic'`
 * — never `'unsafe-inline'`/`'unsafe-eval'` — so an injected inline script with
 * no nonce is blocked. Next.js reads the nonce from this header and stamps it on
 * its own bootstrap scripts automatically.
 */

/** A base64 per-request nonce (128 bits) from the Web Crypto API. */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Build the CSP header value for a request given its nonce. `development`
 * relaxes `script-src` with `'unsafe-eval'` only (React Refresh / Turbopack);
 * inline scripts still require the nonce in every mode.
 */
export function buildCsp(nonce: string, options: { development?: boolean } = {}): string {
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(options.development ? ["'unsafe-eval'"] : []),
  ].join(" ");

  const directives: Record<string, string> = {
    "default-src": "'self'",
    "script-src": scriptSrc,
    // Tailwind/Next inject a stylesheet; styles are not a script-injection
    // vector, so a hashless inline style is tolerated.
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data: blob:",
    "font-src": "'self'",
    "connect-src": "'self'",
    "worker-src": "'self' blob:",
    "manifest-src": "'self'",
    "object-src": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "frame-ancestors": "'none'",
  };

  const serialized = Object.entries(directives)
    .map(([key, value]) => `${key} ${value}`)
    .join("; ");
  return `${serialized}; upgrade-insecure-requests`;
}
