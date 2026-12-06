/**
 * Thin browser client for the Better Auth endpoints (T07), reached through the
 * same-origin BFF proxy at `/bff/api/auth/*`. Credentials ride on the
 * first-party session cookie. These are the only auth flows the admin shell
 * needs: email sign-in (which may demand a second factor), TOTP verification and
 * the password-reset request/commit pair.
 */

const AUTH_BASE = "/bff/api/auth";

export interface AuthResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  /** A user-safe error message, when the call failed. */
  error?: string;
}

async function post<T>(path: string, body: unknown): Promise<AuthResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${AUTH_BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, status: 0, data: null, error: "network" };
  }
  const text = await response.text();
  const data = text ? (safeJson(text) as T) : null;
  if (!response.ok) {
    const message = isRecord(data) && typeof data.message === "string" ? data.message : undefined;
    return { ok: false, status: response.status, data, ...(message ? { error: message } : {}) };
  }
  return { ok: true, status: response.status, data };
}

export interface SignInResponse {
  /** Better Auth sets this when the account has 2FA and a second factor is required. */
  twoFactorRedirect?: boolean;
  token?: string;
  redirect?: boolean;
}

export function signInEmail(input: { email: string; password: string }) {
  return post<SignInResponse>("/sign-in/email", input);
}

export function verifyTotp(input: { code: string }) {
  return post<{ token?: string }>("/two-factor/verify-totp", {
    code: input.code,
    trustDevice: false,
  });
}

export function requestPasswordReset(input: { email: string; redirectTo: string }) {
  return post<unknown>("/request-password-reset", input);
}

export function resetPassword(input: { token: string; newPassword: string }) {
  return post<unknown>("/reset-password", input);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
