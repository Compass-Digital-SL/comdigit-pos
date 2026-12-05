import { describe, expect, it } from "vitest";
import { resetPasswordEmail, verificationEmail } from "./templates.js";

const base = {
  appName: "COMDIGIT POS",
  userName: "Jane",
  to: "jane@example.com",
  url: "https://pos.example.com/verify?token=abc123",
  expiryMinutes: 30,
};

describe("identity email templates", () => {
  it("builds a verification email from the i18n catalog", () => {
    const msg = verificationEmail(base);
    expect(msg.to).toBe("jane@example.com");
    expect(msg.subject).toContain("COMDIGIT POS");
    expect(msg.html).toContain(base.url);
    expect(msg.text).toContain(base.url);
    expect(msg.text).toContain("30 minutes");
    expect(msg.html).toContain("Jane");
  });

  it("builds a reset-password email from the i18n catalog", () => {
    const msg = resetPasswordEmail(base);
    expect(msg.subject.toLowerCase()).toContain("reset");
    expect(msg.html).toContain(base.url);
    expect(msg.text).toContain("30 minutes");
  });

  it("escapes HTML in interpolated values", () => {
    const msg = verificationEmail({ ...base, userName: "<script>alert(1)</script>" });
    expect(msg.html).not.toContain("<script>alert(1)</script>");
    expect(msg.html).toContain("&lt;script&gt;");
  });
});
