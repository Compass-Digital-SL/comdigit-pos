import type { EmailAdapter, EmailMessage } from "./types.js";

/**
 * In-memory email adapter for tests. Records every message so integration tests
 * can assert that a verification / reset email was "sent" and inspect the link
 * or token it carried. Never used in production.
 */
export interface CaptureAdapter extends EmailAdapter {
  readonly sent: EmailMessage[];
  last(): EmailMessage | undefined;
  clear(): void;
}

export function createCaptureAdapter(): CaptureAdapter {
  const sent: EmailMessage[] = [];
  return {
    provider: "capture",
    sent,
    last: () => sent.at(-1),
    clear: () => {
      sent.length = 0;
    },
    async send(message: EmailMessage): Promise<void> {
      sent.push(message);
    },
  };
}
