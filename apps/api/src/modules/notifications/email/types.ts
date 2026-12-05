/**
 * The email adapter interface (T07). Outbound email always goes through an
 * adapter that uses the **customer's own** provider credentials (ADR-0009) —
 * the platform never sends on a shared account. Identity flows (verification,
 * password reset) call {@link EmailAdapter.send}; the concrete adapter is chosen
 * per instance by configuration (SMTP / Resend / Brevo, plus an in-memory
 * `capture` adapter for tests and a Mailpit SMTP sink for local dev).
 */

export interface EmailMessage {
  to: string;
  subject: string;
  /** HTML body. */
  html: string;
  /** Plain-text fallback. */
  text: string;
}

export interface EmailAdapter {
  /** Provider id, for logs and diagnostics (never includes credentials). */
  readonly provider: string;
  send(message: EmailMessage): Promise<void>;
}

/** Thrown when an adapter fails to hand the message to its provider. */
export class EmailSendError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public override readonly cause?: unknown,
  ) {
    super(`email send via ${provider} failed: ${message}`);
    this.name = "EmailSendError";
  }
}
