import { describe, expect, it } from "vitest";
import { buildCsp, generateNonce } from "./csp";

describe("generateNonce", () => {
  it("produces a unique base64 string each call", () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });
});

describe("buildCsp", () => {
  const nonce = "abc123==";

  it("binds inline scripts to the nonce and strict-dynamic", () => {
    const csp = buildCsp(nonce);
    expect(csp).toContain(`'nonce-${nonce}'`);
    expect(csp).toContain("'strict-dynamic'");
  });

  it("never allows inline/eval scripts in production", () => {
    const scriptSrc = directive(buildCsp(nonce), "script-src");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });

  it("allows eval only in development (for the dev runtime), never inline", () => {
    const scriptSrc = directive(buildCsp(nonce, { development: true }), "script-src");
    expect(scriptSrc).toContain("'unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
  });

  it("locks down objects, base-uri and framing", () => {
    const csp = buildCsp(nonce);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
  });
});

function directive(csp: string, name: string): string {
  const part = csp
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${name} `));
  if (!part) throw new Error(`directive ${name} not found in ${csp}`);
  return part;
}
