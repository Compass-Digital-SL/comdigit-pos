import { type EmailAdapter, type EmailMessage, EmailSendError } from "./types.js";

/**
 * Brevo (ex-Sendinblue) email adapter. Calls the Brevo transactional email HTTP
 * API directly (no SDK dependency), authenticating with the customer's own API
 * key via the `api-key` header. The key is never logged.
 */
export interface BrevoConfig {
  apiKey: string;
  /** Sender address; a matching display name is derived from the local part. */
  from: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

export function createBrevoAdapter(config: BrevoConfig): EmailAdapter {
  const doFetch = config.fetchImpl ?? fetch;
  const endpoint = config.endpoint ?? BREVO_ENDPOINT;
  const senderName = config.from.split("@")[0] ?? config.from;
  return {
    provider: "brevo",
    async send(message: EmailMessage): Promise<void> {
      let response: Response;
      try {
        response = await doFetch(endpoint, {
          method: "POST",
          headers: {
            "api-key": config.apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: { email: config.from, name: senderName },
            to: [{ email: message.to }],
            subject: message.subject,
            htmlContent: message.html,
            textContent: message.text,
          }),
        });
      } catch (err) {
        throw new EmailSendError("brevo", (err as Error).message, err);
      }
      if (!response.ok) {
        throw new EmailSendError("brevo", `HTTP ${response.status}`);
      }
    },
  };
}
