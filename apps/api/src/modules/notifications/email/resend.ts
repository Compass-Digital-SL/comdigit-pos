import { type EmailAdapter, type EmailMessage, EmailSendError } from "./types.js";

/**
 * Resend email adapter. Calls the Resend HTTP API directly (no SDK dependency),
 * authenticating with the customer's own API key. The key is sent only in the
 * Authorization header and is never logged.
 */
export interface ResendConfig {
  apiKey: string;
  from: string;
  /** Override for tests; defaults to the public Resend endpoint. */
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export function createResendAdapter(config: ResendConfig): EmailAdapter {
  const doFetch = config.fetchImpl ?? fetch;
  const endpoint = config.endpoint ?? RESEND_ENDPOINT;
  return {
    provider: "resend",
    async send(message: EmailMessage): Promise<void> {
      let response: Response;
      try {
        response = await doFetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: config.from,
            to: [message.to],
            subject: message.subject,
            html: message.html,
            text: message.text,
          }),
        });
      } catch (err) {
        throw new EmailSendError("resend", (err as Error).message, err);
      }
      if (!response.ok) {
        throw new EmailSendError("resend", `HTTP ${response.status}`);
      }
    },
  };
}
