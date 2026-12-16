import { type Locale, t } from "@comdigit/i18n";
import type { EmailMessage } from "../notifications/index.js";

/**
 * The staff-invitation email (T12). Like the identity templates (T07), the
 * subject and body come from the i18n catalog (no hard-coded user-facing
 * strings), the HTML is inline-styled, and the link is shown as text too so it
 * survives plain-text rendering.
 */

export interface InviteTemplateContext {
  appName: string;
  to: string;
  url: string;
  /** Who sent the invitation (display name or identifier). */
  inviterName: string;
  /** Invitation lifetime in days, shown to the invitee. */
  expiryDays: number;
  locale?: Locale;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function inviteEmail(ctx: InviteTemplateContext): EmailMessage {
  const vars = { appName: ctx.appName, inviterName: ctx.inviterName, days: ctx.expiryDays };
  const heading = t("email.invite.heading", vars, ctx.locale);
  const body = t("email.invite.body", vars, ctx.locale);
  const action = t("email.invite.action", vars, ctx.locale);
  const footer = t("email.footer", vars, ctx.locale);
  const safeUrl = escapeHtml(ctx.url);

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
  const text = `${heading}\n\n${body}\n\n${action}: ${ctx.url}\n\n${footer}`;

  return { to: ctx.to, subject: t("email.invite.subject", vars, ctx.locale), html, text };
}
