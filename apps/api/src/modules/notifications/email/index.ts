import { createBrevoAdapter } from "./brevo.js";
import { createCaptureAdapter } from "./capture.js";
import { createResendAdapter } from "./resend.js";
import { createSmtpAdapter } from "./smtp.js";
import type { EmailAdapter } from "./types.js";

export { createBrevoAdapter } from "./brevo.js";
export { type CaptureAdapter, createCaptureAdapter } from "./capture.js";
export { createResendAdapter } from "./resend.js";
export { createSmtpAdapter } from "./smtp.js";
export * from "./types.js";

export type EmailProvider = "smtp" | "resend" | "brevo" | "capture";

/**
 * The email configuration slice the factory needs (built from AppConfig). The
 * credentials (`smtpPass`, `resendApiKey`, `brevoApiKey`) come from the
 * customer's own provisioned environment and must never be logged.
 */
export interface EmailConfig {
  provider: EmailProvider;
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string | undefined;
  smtpPass?: string | undefined;
  resendApiKey?: string | undefined;
  brevoApiKey?: string | undefined;
}

/**
 * Build the configured email adapter. Throws a readable error if the chosen
 * provider is missing its credentials, so a misconfigured instance fails fast.
 */
export function createEmailAdapter(config: EmailConfig): EmailAdapter {
  switch (config.provider) {
    case "smtp":
      return createSmtpAdapter({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        user: config.smtpUser,
        pass: config.smtpPass,
        from: config.from,
      });
    case "resend":
      if (!config.resendApiKey) throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY.");
      return createResendAdapter({ apiKey: config.resendApiKey, from: config.from });
    case "brevo":
      if (!config.brevoApiKey) throw new Error("EMAIL_PROVIDER=brevo requires BREVO_API_KEY.");
      return createBrevoAdapter({ apiKey: config.brevoApiKey, from: config.from });
    case "capture":
      return createCaptureAdapter();
    default: {
      const exhaustive: never = config.provider;
      throw new Error(`Unknown EMAIL_PROVIDER: ${String(exhaustive)}`);
    }
  }
}
