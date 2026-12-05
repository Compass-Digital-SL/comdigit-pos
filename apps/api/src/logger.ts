/**
 * pino redaction (ADR-0016, security.md "pino redaction paths"). No secret or
 * personal data may reach the logs or telemetry. Paths cover the places those
 * values land in Fastify's request/response log bindings plus a set of
 * wildcarded field names, so a handler that logs a body or an object with a
 * `password`/`pin`/`token`/`phone`/`email` field is scrubbed too.
 *
 * pino wildcards: `*.foo` matches `foo` one level deep; `*` is any single key.
 * We list both the known Fastify request/response locations and generic
 * one/two-level wildcards for the sensitive field names so nested DTOs are
 * covered without logging-time traversal cost beyond what pino already does.
 */
export const REDACT_PATHS: string[] = [
  // Transport-level secrets on the Fastify req/res log bindings.
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-csrf-token"]',
  'req.headers["idempotency-key"]',
  "res.headers['set-cookie']",

  // Sensitive field names, one and two levels deep, anywhere we log an object.
  "password",
  "*.password",
  "*.*.password",
  "pin",
  "*.pin",
  "*.*.pin",
  "token",
  "*.token",
  "*.*.token",
  "accessToken",
  "*.accessToken",
  "refreshToken",
  "*.refreshToken",
  "secret",
  "*.secret",
  "*.*.secret",
  // Email-provider and auth credentials (T07): SMTP password, provider API keys.
  "apiKey",
  "*.apiKey",
  "*.*.apiKey",
  "pass",
  "*.pass",
  "*.*.pass",
  "smtpPass",
  "*.smtpPass",
  "resendApiKey",
  "*.resendApiKey",
  "brevoApiKey",
  "*.brevoApiKey",
  "authorization",
  "*.authorization",
  "cookie",
  "*.cookie",
  "phone",
  "*.phone",
  "*.*.phone",
  "email",
  "*.email",
  "*.*.email",
];

export const REDACT_CENSOR = "[REDACTED]";

/** The concrete pino options shape the app logger and tests share. */
export interface AppLoggerOptions {
  level: string;
  redact: { paths: string[]; censor: string };
  serializers: {
    req(request: { method: string; url: string; id: string }): {
      id: string;
      method: string;
      url: string;
    };
  };
}

/** The pino options object, reused by the app logger and by tests. */
export function loggerOptions(level: string): AppLoggerOptions {
  return {
    level,
    redact: { paths: REDACT_PATHS, censor: REDACT_CENSOR },
    // Keep request logs lean and PII-free: log ids and route, not raw headers.
    serializers: {
      req(request: { method: string; url: string; id: string }) {
        return { id: request.id, method: request.method, url: request.url };
      },
    },
  };
}
