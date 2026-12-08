import type { Catalog } from "../types.js";

/**
 * English catalogue — the complete, canonical source of user-facing strings.
 * Every other locale falls back to this one, so `en` must define every key.
 *
 * Keys are flat and dot-namespaced (`<area>.<thing>.<part>`). `{name}` slots are
 * interpolated at call time. This flat shape is consumed both by the
 * framework-agnostic {@link t} helper (used by the API's email templates) and,
 * from T11b, by next-intl in the Next.js admin shell.
 */
export const en = {
  // --- Identity emails (T07) ---
  "email.verify.subject": "Confirm your {appName} email",
  "email.verify.heading": "Confirm your email",
  "email.verify.body":
    "Hi {name}, confirm your email address to activate your {appName} account. This link expires in {minutes} minutes.",
  "email.verify.action": "Confirm email",
  "email.reset.subject": "Reset your {appName} password",
  "email.reset.heading": "Reset your password",
  "email.reset.body":
    "Hi {name}, we received a request to reset your {appName} password. This link expires in {minutes} minutes. If you did not request this, you can ignore this email.",
  "email.reset.action": "Reset password",
  "email.footer": "This is an automated message from {appName}. Please do not reply.",

  // --- Staff invitation email (T12) ---
  "email.invite.subject": "You're invited to {appName}",
  "email.invite.heading": "You've been invited",
  "email.invite.body":
    "{inviterName} has invited you to join {appName}. Accept the invitation to set your password and sign in. This invitation expires in {days} days.",
  "email.invite.action": "Accept invitation",

  // --- Design-system components (T11) ---
  "ui.command.placeholder": "Type a command or search…",
  "ui.command.empty": "No results found.",
  "ui.command.label": "Command palette",
  "ui.table.empty": "No rows to show.",
  "ui.table.loading": "Loading…",
  "ui.dialog.close": "Close",
  "ui.form.required": "This field is required.",
  "ui.money.currencyLabel": "Amount in {currency}",
  "ui.qty.label": "Quantity",
  "ui.toast.dismiss": "Dismiss notification",
  "ui.toast.region": "Notifications",
  "ui.scanner.start": "Start scanning",
  "ui.scanner.stop": "Stop scanning",
  "ui.scanner.torch": "Toggle torch",
  "ui.scanner.permissionDenied": "Camera access was denied. Allow it to scan.",
  "ui.scanner.noCamera": "No camera is available on this device.",
  "ui.scanner.unsupported": "Barcode scanning is not supported on this device.",
  "ui.scanner.scanning": "Point the camera at a barcode.",
  "ui.nav.primary": "Primary navigation",
  "ui.nav.toggle": "Toggle navigation",

  // --- Admin shell (T11b) ---
  "admin.signin.title": "Sign in",
  "admin.signin.email": "Email",
  "admin.signin.password": "Password",
  "admin.signin.submit": "Sign in",
  "admin.signin.twofa": "Authentication code",
  "admin.signin.forgot": "Forgot your password?",
  "admin.signin.error": "Sign-in failed. Check your details and try again.",
  "admin.twofa.title": "Two-factor authentication",
  "admin.twofa.hint": "Enter the 6-digit code from your authenticator app.",
  "admin.twofa.submit": "Verify",
  "admin.twofa.error": "That code was not accepted. Try again.",
  "admin.forgot.title": "Reset your password",
  "admin.forgot.submit": "Send reset link",
  "admin.forgot.sent": "If that email is registered, a reset link is on its way.",
  "admin.reset.title": "Choose a new password",
  "admin.reset.password": "New password",
  "admin.reset.confirm": "Confirm password",
  "admin.reset.submit": "Update password",
  "admin.reset.mismatch": "The passwords do not match.",
  "admin.reset.done": "Your password has been updated. Sign in to continue.",
  "admin.reset.invalid": "This reset link is invalid or has expired.",
  "admin.nav.dashboard": "Dashboard",
  "admin.nav.catalog": "Catalog",
  "admin.nav.inventory": "Inventory",
  "admin.nav.sales": "Sales",
  "admin.nav.customers": "Customers",
  "admin.nav.reports": "Reports",
  "admin.nav.settings": "Settings",
  "admin.nav.group": "Go to",
  "admin.nav.aria": "Primary navigation",
  "admin.switcher.tenant": "Business",
  "admin.switcher.location": "Location",
  "admin.dashboard.empty": "Nothing to show yet.",
  "admin.placeholder.soon": "This section arrives in a later release.",
  "admin.signout": "Sign out",
  "admin.loading": "Working…",
  "admin.error.generic": "Something went wrong. Please try again.",
  "admin.status.supportExpired": "Support expired",
} satisfies Catalog;
