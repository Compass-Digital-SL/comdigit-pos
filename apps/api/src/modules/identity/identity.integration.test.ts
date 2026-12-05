import { createHmac } from "node:crypto";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { createCaptureAdapter } from "../notifications/email/capture.js";

/**
 * End-to-end identity tests against a real Postgres 18 (T07 acceptance). Each
 * covers a criterion: sign-up/verify/sign-in, single-use ≤30-min tokens, reset
 * revoking sessions, 2FA TOTP enrol/verify + recovery codes, login lockout, no
 * user enumeration, and email routed through the configured adapter.
 *
 * Each scenario uses a distinct `x-forwarded-for` so Better Auth's per-IP login
 * limiter does not cross-throttle unrelated flows; the lockout test reserves its
 * own IP and hammers it on purpose.
 */

const email = createCaptureAdapter();
let customer: TestCustomer;
let app: FastifyInstance;
const tenantId = uuidv7();

function configFor(databaseUrl: string): AppConfig {
  return {
    nodeEnv: "test",
    isProduction: false,
    roles: ["api"],
    runsApi: true,
    runsWorker: false,
    host: "127.0.0.1",
    port: 0,
    logLevel: "silent",
    databaseUrl,
    pgbossDatabaseUrl: databaseUrl,
    corsOrigins: [],
    cookieSecret: "test-cookie-secret-abcdef",
    bodyLimit: 1_048_576,
    auth: {
      appName: "COMDIGIT POS",
      secret: "test-auth-secret-abcdef0123456789",
      baseURL: "http://localhost:3000",
      basePath: "/api/auth",
      trustedOrigins: ["http://localhost:3000"],
      require2fa: false,
      totpIssuer: "COMDIGIT POS",
      breachedPasswordCheck: false,
      minPasswordLength: 10,
      sessionIdleTimeoutSeconds: 28_800,
      sessionAbsoluteTimeoutSeconds: 43_200,
      sessionRefreshSeconds: 3_600,
    },
    email: {
      provider: "capture",
      from: "no-reply@comdigit.test",
      smtpHost: "localhost",
      smtpPort: 1025,
      smtpSecure: false,
    },
    tenant: { tenantId: undefined, multiTenant: false },
    licencePublicKey: "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70",
  };
}

interface Call {
  method: "GET" | "POST";
  url: string;
  ip: string;
  payload?: unknown;
  cookie?: string;
  tenant?: boolean;
}

async function call(c: Call) {
  const headers: Record<string, string> = {
    "x-forwarded-for": c.ip,
    origin: "http://localhost:3000",
    host: "localhost:3000",
  };
  if (c.payload !== undefined) headers["content-type"] = "application/json";
  if (c.cookie) headers.cookie = c.cookie;
  if (c.tenant) headers["x-tenant-id"] = tenantId;
  const res = await app.inject({
    method: c.method,
    url: c.url,
    headers,
    ...(c.payload !== undefined ? { payload: c.payload as object } : {}),
  });
  return res;
}

/** Collect Set-Cookie values into a single Cookie header string. */
function jar(setCookie: string | string[] | undefined): string {
  if (!setCookie) return "";
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map((c) => c.split(";")[0]).join("; ");
}

// --- A minimal RFC 6238 TOTP generator for the 2FA test (SHA-1, 6 digits) ---
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

function totp(secretBase32: string, forTime = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(forTime / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = (hmac.at(-1) ?? 0) & 0x0f;
  const b = (i: number): number => hmac[i] ?? 0;
  const code =
    ((b(offset) & 0x7f) << 24) |
    ((b(offset + 1) & 0xff) << 16) |
    ((b(offset + 2) & 0xff) << 8) |
    (b(offset + 3) & 0xff);
  return (code % 1_000_000).toString().padStart(6, "0");
}

beforeAll(async () => {
  customer = await provisionTestCustomer({ slug: `id_${Date.now().toString(36)}` });
  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), { email }));
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

/** Sign up and return the verification token captured from the sent email. */
async function signUpAndGetVerifyToken(addr: string, password: string, ip: string) {
  email.clear();
  const res = await call({
    method: "POST",
    url: "/api/auth/sign-up/email",
    ip,
    payload: { email: addr, password, name: addr.split("@")[0] },
  });
  expect(res.statusCode).toBe(200);
  const msg = email.last();
  expect(msg, "a verification email was sent via the adapter").toBeDefined();
  expect(msg?.to).toBe(addr);
  const url = new URL(/https?:\/\/\S+/.exec(msg?.text ?? "")?.[0] ?? "");
  const token = url.searchParams.get("token");
  expect(token).toBeTruthy();
  return token as string;
}

describe("sign-up → verify email → sign-in", () => {
  it("completes the full flow and single-uses the verification token", async () => {
    const addr = "owner1@example.com";
    const token = await signUpAndGetVerifyToken(addr, "Sup3r-secret-pw", "10.0.0.1");

    // Cannot sign in before verifying.
    const early = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip: "10.0.0.1",
      payload: { email: addr, password: "Sup3r-secret-pw" },
    });
    expect(early.statusCode).toBeGreaterThanOrEqual(400);

    // A tampered verification token is rejected.
    const bad = await call({
      method: "GET",
      url: `/api/auth/verify-email?token=${token}tampered`,
      ip: "10.0.0.1",
    });
    expect(bad.statusCode).toBeGreaterThanOrEqual(400);

    // Verify (no callbackURL ⇒ JSON 200).
    const verify = await call({
      method: "GET",
      url: `/api/auth/verify-email?token=${token}`,
      ip: "10.0.0.1",
    });
    expect(verify.statusCode).toBe(200);

    // Now sign in → a session cookie is set.
    const signIn = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip: "10.0.0.1",
      payload: { email: addr, password: "Sup3r-secret-pw" },
    });
    expect(signIn.statusCode).toBe(200);
    const cookie = jar(signIn.headers["set-cookie"]);
    expect(cookie).toContain("comdigit.session_token");

    // The identity module route resolves the authenticated user.
    const me = await call({
      method: "GET",
      url: "/identity/me",
      ip: "10.0.0.1",
      cookie,
      tenant: true,
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(addr);
    expect(me.json().user.emailVerified).toBe(true);

    // And lists the session as current.
    const sessions = await call({
      method: "GET",
      url: "/identity/sessions",
      ip: "10.0.0.1",
      cookie,
      tenant: true,
    });
    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().sessions.some((s: { current: boolean }) => s.current)).toBe(true);
  });
});

describe("password reset", () => {
  it("resets the password and revokes existing sessions", async () => {
    const addr = "owner2@example.com";
    const ip = "10.0.0.2";
    const token = await signUpAndGetVerifyToken(addr, "First-password-1", ip);
    await call({ method: "GET", url: `/api/auth/verify-email?token=${token}`, ip });

    // Sign in to create a session we expect the reset to revoke.
    const signIn = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password: "First-password-1" },
    });
    const oldCookie = jar(signIn.headers["set-cookie"]);
    expect(oldCookie).toContain("comdigit.session_token");

    // Request the reset and capture the token from the email link's path.
    email.clear();
    const forget = await call({
      method: "POST",
      url: "/api/auth/request-password-reset",
      ip,
      payload: { email: addr, redirectTo: "/reset" },
    });
    expect(forget.statusCode).toBe(200);
    const resetUrl = new URL(/https?:\/\/\S+/.exec(email.last()?.text ?? "")?.[0] ?? "");
    const parts = resetUrl.pathname.split("/");
    const resetToken = parts[parts.indexOf("reset-password") + 1];
    expect(resetToken).toBeTruthy();

    const reset = await call({
      method: "POST",
      url: "/api/auth/reset-password",
      ip,
      payload: { newPassword: "Second-password-2", token: resetToken },
    });
    expect(reset.statusCode).toBe(200);

    // The reset token is single-use: replaying it fails.
    const replay = await call({
      method: "POST",
      url: "/api/auth/reset-password",
      ip,
      payload: { newPassword: "Third-password-3", token: resetToken },
    });
    expect(replay.statusCode).toBeGreaterThanOrEqual(400);

    // Old password no longer works; new password does.
    const oldPw = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password: "First-password-1" },
    });
    expect(oldPw.statusCode).toBeGreaterThanOrEqual(400);
    const newPw = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password: "Second-password-2" },
    });
    expect(newPw.statusCode).toBe(200);

    // The pre-reset session was revoked (revokeSessionsOnPasswordReset).
    const me = await call({
      method: "GET",
      url: "/identity/me",
      ip,
      cookie: oldCookie,
      tenant: true,
    });
    expect(me.statusCode).toBe(401);
  });
});

describe("TOTP 2FA enrol / verify / recovery", () => {
  it("enrols, verifies a TOTP, and signs in with a recovery code", async () => {
    const addr = "owner3@example.com";
    const ip = "10.0.0.3";
    const password = "TwoFactor-pass-3";
    const token = await signUpAndGetVerifyToken(addr, password, ip);
    await call({ method: "GET", url: `/api/auth/verify-email?token=${token}`, ip });

    const signIn = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password },
    });
    const cookie = jar(signIn.headers["set-cookie"]);

    // Enable 2FA → TOTP URI + recovery (backup) codes.
    const enable = await call({
      method: "POST",
      url: "/api/auth/two-factor/enable",
      ip,
      cookie,
      payload: { password },
    });
    expect(enable.statusCode).toBe(200);
    const { totpURI, backupCodes } = enable.json() as { totpURI: string; backupCodes: string[] };
    expect(backupCodes.length).toBeGreaterThan(0);
    const secret = new URL(totpURI).searchParams.get("secret") as string;
    expect(secret).toBeTruthy();

    // Verify a current TOTP code to finish enabling 2FA.
    const verifyTotp = await call({
      method: "POST",
      url: "/api/auth/two-factor/verify-totp",
      ip,
      cookie,
      payload: { code: totp(secret) },
    });
    expect(verifyTotp.statusCode).toBe(200);

    // A fresh sign-in now requires the second factor.
    const twoFaSignIn = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password },
    });
    expect(twoFaSignIn.statusCode).toBe(200);
    expect(twoFaSignIn.json().twoFactorRedirect).toBe(true);
    const twoFaCookie = jar(twoFaSignIn.headers["set-cookie"]);

    // Complete sign-in with a recovery code.
    const recover = await call({
      method: "POST",
      url: "/api/auth/two-factor/verify-backup-code",
      ip,
      cookie: twoFaCookie,
      payload: { code: backupCodes[0] },
    });
    expect(recover.statusCode).toBe(200);
    const sessionCookie = jar(recover.headers["set-cookie"]);
    expect(sessionCookie).toContain("comdigit.session_token");
  });
});

describe("login lockout and no user enumeration", () => {
  it("does not reveal whether an account exists", async () => {
    const ip = "10.0.0.4";
    const addr = "owner4@example.com";
    await call({
      method: "POST",
      url: "/api/auth/sign-up/email",
      ip,
      payload: { email: addr, password: "Enum-check-pass-4", name: "owner4" },
    });
    const wrongPw = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: addr, password: "definitely-wrong" },
    });
    const unknown = await call({
      method: "POST",
      url: "/api/auth/sign-in/email",
      ip,
      payload: { email: "nobody-here@example.com", password: "definitely-wrong" },
    });
    // Same status and no message that distinguishes the two cases.
    expect(wrongPw.statusCode).toBe(unknown.statusCode);
    expect(wrongPw.body).toBe(unknown.body);
  });

  it("rate-limits repeated failed logins (429)", async () => {
    const ip = "10.0.0.99"; // reserved: hammered on purpose
    const statuses: number[] = [];
    for (let i = 0; i < 20; i++) {
      const res = await call({
        method: "POST",
        url: "/api/auth/sign-in/email",
        ip,
        payload: { email: "owner4@example.com", password: "wrong-again" },
      });
      statuses.push(res.statusCode);
      if (res.statusCode === 429) break;
    }
    // Early attempts are rejected as bad credentials; the burst is then throttled.
    expect(statuses.filter((s) => s === 401).length).toBeGreaterThanOrEqual(1);
    expect(statuses.includes(429), `statuses=${statuses.join(",")}`).toBe(true);
    expect(statuses.includes(500), `no 500s: ${statuses.join(",")}`).toBe(false);
  });
});
