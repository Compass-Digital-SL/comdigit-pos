import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { loggerOptions, REDACT_CENSOR } from "./logger.js";

/**
 * Proves the pino redaction config scrubs secrets and personal data
 * (security.md: pino redaction paths). Acceptance: authorization, cookies,
 * passwords, PINs, tokens, phone and email are redacted in logs.
 */
function captureLog(payload: Record<string, unknown>): string {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  const options = loggerOptions("info");
  const log = pino({ level: options.level, redact: options.redact }, sink);
  log.info(payload, "test");
  return lines.join("");
}

describe("logger redaction", () => {
  it("redacts transport secrets and sensitive fields", () => {
    const out = captureLog({
      req: { headers: { authorization: "Bearer secret-token", cookie: "session=abc" } },
      res: { headers: { "set-cookie": "session=xyz" } },
      password: "hunter2",
      pin: "1234",
      token: "tok_live_abc",
      user: { phone: "+94771234567", email: "jane@example.com", pin: "9999" },
      // T07: email-provider and auth credentials must also be scrubbed.
      email_config: { smtpPass: "smtp-pw-secret", apiKey: "re_live_key", pass: "plain-pw" },
      resendApiKey: "re_top_level",
      brevoApiKey: "xkeysib-top",
    });

    for (const leak of [
      "Bearer secret-token",
      "session=abc",
      "session=xyz",
      "hunter2",
      "1234",
      "tok_live_abc",
      "+94771234567",
      "jane@example.com",
      "9999",
      "smtp-pw-secret",
      "re_live_key",
      "plain-pw",
      "re_top_level",
      "xkeysib-top",
    ]) {
      expect(out).not.toContain(leak);
    }
    expect(out).toContain(REDACT_CENSOR);
  });
});
