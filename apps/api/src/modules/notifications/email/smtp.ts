import nodemailer, { type Transporter } from "nodemailer";
import { type EmailAdapter, type EmailMessage, EmailSendError } from "./types.js";

/**
 * SMTP email adapter (nodemailer). Used both for real customer SMTP and for the
 * local Mailpit sink (docker-compose.dev.yml, SMTP on :1025). Credentials come
 * from the customer's own configuration and are never logged.
 */
export interface SmtpConfig {
  host: string;
  port: number;
  /** STARTTLS / implicit TLS. Mailpit dev uses false. */
  secure: boolean;
  user?: string | undefined;
  pass?: string | undefined;
  from: string;
}

export function createSmtpAdapter(config: SmtpConfig): EmailAdapter {
  let transporter: Transporter | undefined;
  const transport = (): Transporter => {
    if (!transporter) {
      transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        auth: config.user ? { user: config.user, pass: config.pass } : undefined,
      });
    }
    return transporter;
  };

  return {
    provider: "smtp",
    async send(message: EmailMessage): Promise<void> {
      try {
        await transport().sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });
      } catch (err) {
        throw new EmailSendError("smtp", (err as Error).message, err);
      }
    },
  };
}
