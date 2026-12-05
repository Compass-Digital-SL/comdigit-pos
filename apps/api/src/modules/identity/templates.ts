import { type Locale, t } from "@comdigit/i18n";
import type { EmailMessage } from "../notifications/index.js";

/**
 * Identity email templates (T07). Subjects and bodies come from the i18n
 * catalog (no hard-coded user-facing strings, CLAUDE.md); this module only
 * assembles them into an {@link EmailMessage}. The HTML is deliberately minimal
 * and inline-styled — email clients strip <style>/external CSS — and the link
 * is always shown as text as well, so it survives plain-text rendering.
 */

export interface TemplateContext {
  appName: string;
  userName: string;
  to: string;
  url: string;
  /** Token lifetime shown to the user, in minutes. */
  expiryMinutes: number;
  locale?: Locale;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function layout(
  heading: string,
  body: string,
  action: string,
  url: string,
  footer: string,
): {
  html: string;
  text: string;
} {
  const safeUrl = escapeHtml(url);
  const html = [
    '<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;color:#111">',
    `<h1 style="font-size:20px">${escapeHtml(heading)}</h1>`,
    `<p style="font-size:14px;line-height:1.5">${escapeHtml(body)}</p>`,
    `<p><a href="${safeUrl}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(action)}</a></p>`,
    `<p style="font-size:12px;word-break:break-all;color:#555">${safeUrl}</p>`,
    `<hr style="border:none;border-top:1px solid #eee"/>`,
    `<p style="font-size:11px;color:#888">${escapeHtml(footer)}</p>`,
    "</div>",
  ].join("");
  const text = `${heading}\n\n${body}\n\n${action}: ${url}\n\n${footer}`;
  return { html, text };
}

export function verificationEmail(ctx: TemplateContext): EmailMessage {
  const vars = { appName: ctx.appName, name: ctx.userName, minutes: ctx.expiryMinutes };
  const { html, text } = layout(
    t("email.verify.heading", vars, ctx.locale),
    t("email.verify.body", vars, ctx.locale),
    t("email.verify.action", vars, ctx.locale),
    ctx.url,
    t("email.footer", vars, ctx.locale),
  );
  return { to: ctx.to, subject: t("email.verify.subject", vars, ctx.locale), html, text };
}

export function resetPasswordEmail(ctx: TemplateContext): EmailMessage {
  const vars = { appName: ctx.appName, name: ctx.userName, minutes: ctx.expiryMinutes };
  const { html, text } = layout(
    t("email.reset.heading", vars, ctx.locale),
    t("email.reset.body", vars, ctx.locale),
    t("email.reset.action", vars, ctx.locale),
    ctx.url,
    t("email.footer", vars, ctx.locale),
  );
  return { to: ctx.to, subject: t("email.reset.subject", vars, ctx.locale), html, text };
}
