import { describe, expect, it, vi } from "vitest";
import { createBrevoAdapter } from "./brevo.js";
import { createCaptureAdapter } from "./capture.js";
import { createEmailAdapter } from "./index.js";
import { createResendAdapter } from "./resend.js";
import { EmailSendError } from "./types.js";

const message = { to: "staff@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("email adapter factory", () => {
  it("selects the capture adapter and records messages", async () => {
    const adapter = createEmailAdapter({
      provider: "capture",
      from: "no-reply@x.test",
      smtpHost: "localhost",
      smtpPort: 1025,
      smtpSecure: false,
    });
    expect(adapter.provider).toBe("capture");
    await adapter.send(message);
    // The capture adapter exposes the recorded messages.
    expect((adapter as unknown as { sent: unknown[] }).sent).toHaveLength(1);
  });

  it("throws when resend is selected without an API key", () => {
    expect(() =>
      createEmailAdapter({
        provider: "resend",
        from: "no-reply@x.test",
        smtpHost: "localhost",
        smtpPort: 1025,
        smtpSecure: false,
      }),
    ).toThrow(/RESEND_API_KEY/);
  });
});

describe("resend adapter", () => {
  it("POSTs to the Resend API with a bearer key", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const adapter = createResendAdapter({
      apiKey: "re_test_key",
      from: "no-reply@x.test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await adapter.send(message);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(init.body as string)).toMatchObject({ to: ["staff@example.com"] });
  });

  it("raises EmailSendError on a non-2xx response", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad", { status: 422 }));
    const adapter = createResendAdapter({
      apiKey: "re_test_key",
      from: "no-reply@x.test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(adapter.send(message)).rejects.toBeInstanceOf(EmailSendError);
  });
});

describe("brevo adapter", () => {
  it("POSTs to the Brevo API with the api-key header", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 201 }));
    const adapter = createBrevoAdapter({
      apiKey: "xkeysib-test",
      from: "no-reply@x.test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await adapter.send(message);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers["api-key"]).toBe("xkeysib-test");
    expect(JSON.parse(init.body as string)).toMatchObject({
      to: [{ email: "staff@example.com" }],
    });
  });
});

describe("capture adapter", () => {
  it("clears recorded messages", async () => {
    const adapter = createCaptureAdapter();
    await adapter.send(message);
    expect(adapter.last()).toEqual(message);
    adapter.clear();
    expect(adapter.sent).toHaveLength(0);
  });
});
