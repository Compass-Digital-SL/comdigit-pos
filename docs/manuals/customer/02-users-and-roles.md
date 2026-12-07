# 2. Users, roles and sign-in

> **Status:** sign-in, two-factor authentication, password reset (T07) and **roles, permissions and manager override** (T09, section 2.6) are written here. Staff invitations and the role-management screens (T12), and POS PINs (T20–T21), are added by those tasks. Screenshots are added in T45.

Your COMDIGIT account is an **email address and password**. Each shop (customer) has its own user list — your login works only on your own shop's system.

## 2.1 Sign in

Desktop and phone both sign in the same way.

1. Open COMDIGIT and enter your **email** and **password**.
2. Select **Sign in** (desktop shortcut: **Enter**).
3. If two-factor authentication is on (see 2.3), enter the 6-digit code from your authenticator app.

If the email or password is wrong, you see the same message either way — the system never tells you whether an email is registered. After several wrong tries in a row, sign-in is briefly locked; wait a minute and try again, or reset your password.

**Before you can sign in the first time, you must confirm your email** (see 2.2).

## 2.2 Confirm your email

When your account is created you get an email, **"Confirm your &lt;shop&gt; email"**.

1. Open the email and select **Confirm email** (or copy the link into your browser).
2. The link works **once** and expires **30 minutes** after it is sent. If it has expired, sign in again to have a new one sent.

Until your email is confirmed you cannot sign in.

## 2.3 Two-factor authentication (2FA)

Two-factor authentication adds a 6-digit code from an authenticator app (Google Authenticator, Authy, 1Password, etc.) on top of your password.

**Turn it on**

1. Go to **Settings → Security → Two-factor authentication** and select **Set up**.
2. Scan the QR code with your authenticator app (or type in the shown key).
3. Enter the current 6-digit code to confirm, then **Save**.
4. **Save your recovery codes.** You are shown a short list of one-time recovery codes — store them somewhere safe (not on the same phone). Each code signs you in once if you lose your authenticator.

**Sign in with 2FA:** after your password, enter the current 6-digit code. If you have lost your authenticator, select **Use a recovery code** and enter one of your saved codes.

> Your shop may **require** 2FA for owners, admins and managers. When it is required and you have not set it up, you are prompted to do so at sign-in. (Requirement by role is configured from T09/T12.)

## 2.4 Reset your password

1. On the sign-in screen select **Forgot password?** and enter your email.
2. You always see the same confirmation, whether or not the email is registered — so the screen never reveals who has an account.
3. If the address is registered, you get a **"Reset your &lt;shop&gt; password"** email. Select **Reset password**.
4. The link works **once** and expires **30 minutes** after it is sent. Choose a new password (at least 10 characters).

**When you reset your password, you are signed out everywhere else** — every other device has to sign in again. Passwords that are known to have appeared in data breaches are rejected; pick a different one. (This breach check can be turned off for shops that run fully offline.)

## 2.5 Your sessions

Go to **Settings → Security → Active sessions** to see where you are signed in.

- **Sign out** a single device, or
- **Sign out everywhere else** to end every session except the one you are using.

Sessions also end on their own: after **8 hours** of inactivity, and in any case **12 hours** after you signed in, you are asked to sign in again.

## 2.6 Roles, permissions and manager override

What each person can do is decided by their **role**, not by who they are. A role is a named bundle of **permissions** (for example "ring up a sale", "void a sale", "apply a discount", "read reports"). Everyone is **denied by default** — they can only do what their role allows.

**System roles.** Every shop starts with seven ready-made roles. You can also create your own.

| Role | For | Can, broadly |
|---|---|---|
| **Owner** | The shop owner | Everything. |
| **Admin** | A trusted manager of the whole system | Everything operational, plus users, roles and settings. |
| **Manager** | Shop-floor supervisor | Sell, void, reverse, refund, discount, reconcile cash, manage catalogue and stock, read reports — and **authorise overrides**. |
| **Cashier** | Till operator | Sell and quote, small line discounts, look up customers and the catalogue. |
| **Stock Keeper** | Stock and purchasing | Catalogue and stock, transfers, stock-takes, purchasing. |
| **Accountant** | Books | Reports, cash reconciliation, customer credit. |
| **Pharmacist** | Dispensing | Sell, dispense prescriptions, catalogue and stock lookups. |

**Locations.** A role can be granted for **all locations** or for **one location only**. A cashier scoped to your Main Store cannot act at a branch — at the branch they have no permissions there.

**Discount limits.** Each role has a **discount ceiling** (a maximum percentage for a line and for a whole order). A cashier might be capped at 5%. Trying to go above the ceiling does not just fail — it asks for a **manager override**.

### Manager override

Some actions are restricted (voiding a sale, a price override, a discount above the limit, opening the drawer with no sale, selling over a customer's credit limit, and so on). When a cashier hits one:

1. The till asks for a **supervisor** to approve, for that one action.
2. A supervisor who holds the permission approves — with their **password** online (a **PIN** on the POS, added in a later release).
3. This creates a **single-use** approval that is valid for **60 seconds**, tied to that exact action. It cannot be reused, cannot be used for a different action, and expires if not used in time.
4. **Both people are recorded** in the audit log — who asked and who approved.

### The audit log

Every sensitive action is written to an **append-only audit log**: who did it, when, from which terminal, and a before/after summary. The log can never be edited or deleted — not even by the owner — and it is **tamper-evident** (a built-in check detects any change made outside the system). Owners and admins can read it; the screens to browse it arrive with the back office.
