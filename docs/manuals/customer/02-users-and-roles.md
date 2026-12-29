# 2. Users, roles and sign-in

> **Status:** sign-in, two-factor authentication, password reset (T07), **roles, permissions and manager override** (T09, section 2.6), and **staff invitations, user management, custom roles, POS PINs and support access** (T12, sections 2.7–2.10) are written here. The back-office *screens* for T12 (the Users, Roles and Audit pages, and the support-consent screen) arrive with the admin UI; this chapter describes how they behave. On-terminal PIN entry is T20–T21. Screenshots are added in T45.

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

> Your shop may **require** 2FA for **owners and admins** (and Compass platform staff). When it is required and you have not set it up, you **cannot use the back office** until you do — you are sent straight to the 2FA setup screen. Reading your own profile and setting up 2FA are the only things you can do until then.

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

**Locations.** A role can be granted for **all locations** or for **one location only**. A cashier scoped to your Main Store cannot act at a branch — at the branch they have no permissions there. Lists such as stock, serials and terminals show only the locations your role covers. Changes that affect every shop, such as a default price or shop-wide settings, need a role for all locations. If you have only one shop, a role at that shop is enough to set default prices.

**Discount limits.** Each role has a **discount ceiling** (a maximum percentage for a line and for a whole order). A cashier might be capped at 5%. Trying to go above the ceiling does not just fail — it asks for a **manager override**.

### Manager override

Some actions are restricted (voiding a sale, a price override, a discount above the limit, opening the drawer with no sale, selling over a customer's credit limit, and so on). When a cashier hits one:

1. The till asks for a **supervisor** to approve, for that one action.
2. A supervisor who holds the permission approves — with their **password** online (a **PIN** on the POS, added in a later release).
3. This creates a **single-use** approval that is valid for **60 seconds**, tied to that exact action. It cannot be reused, cannot be used for a different action, and expires if not used in time.
4. **Both people are recorded** in the audit log — who asked and who approved.

### The audit log

Every sensitive action is written to an **append-only audit log**: who did it, when, from which terminal, and a before/after summary. The log can never be edited or deleted — not even by the owner — and it is **tamper-evident** (a built-in check detects any change made outside the system). Owners and admins can read it and filter by **who** (actor), **what** (action) and **date range**. When an action is performed under support access (2.10), the log shows **both** the Compass staff member and the user they were acting as.

## 2.7 Manage users and invitations

Anyone with the **Manage users** permission (Owner and Admin by default) manages staff from **Settings → Users**.

**Invite someone.** Enter their **email**, pick a **role**, and choose whether the role applies to **all locations** or specific ones. They get a **"You're invited to &lt;shop&gt;"** email with a link that works **once** and expires after **7 days**. They set their own name and password on that link — this is the **only** way a new staff account is created; nobody can sign up without an invitation. You can **resend** (issues a fresh link) or **cancel** a pending invitation.

**Edit a user.** Change their **roles** and **location scope** at any time. You can only grant a role whose permissions you yourself hold — you can never hand out more access than you have. For each role you tick, choose **All locations** or the locations it applies to; a role is never widened unless you choose it. If your own role covers one location, you can grant roles only there, and you cannot change the roles of someone who also works elsewhere.

**Deactivate / reactivate.** Deactivating a user **signs them out of every device immediately** and **revokes their POS PIN** (the terminal wipes it at its next sync). Their history is kept. Reactivate to restore access (they set a PIN again).

**Reset two-factor.** If someone loses their authenticator, reset their 2FA from their user row. Their old enrolment is cleared and — if their role requires 2FA — they must set it up again before they can use the back office.

## 2.8 POS PINs

A **PIN** (4–6 digits) lets a cashier unlock the till quickly on a shared terminal. Set or reset a user's PIN from their row in **Settings → Users**. The PIN is stored only as a secure hash and is delivered to enrolled terminals at sync time (on-terminal entry and lockout are part of the POS). A PIN is never a login on its own — it only unlocks a session on an already-enrolled device.

## 2.9 Custom roles

Beyond the seven system roles (which cannot be changed), anyone with **Manage roles** can create **custom roles** from **Settings → Roles**: give the role a name, tick the **permissions** it grants (grouped by area) and set its **discount ceiling**. You can only tick permissions you hold yourself. Editing a role changes it for everyone who has it, so you can edit one only if you can manage roles, and hold its permissions, at every location where it is used or offered in a pending invitation. If you have only one shop, a role at that shop is enough, except for adding permissions or raising the discount ceiling on a role someone has for **all locations**: that needs someone who manages roles at all locations, because the change would also apply to any shop you open later. A custom role can be edited, and deleted once no user is assigned to it. System roles are read-only.

## 2.10 Support access (Compass impersonation)

Compass support can only act inside your shop with your **explicit, time-limited consent**.

1. From **Settings → Support access**, an Owner or Admin **grants consent** for a chosen period (up to **4 hours**), optionally with a note.
2. While consent is active, a Compass support agent can **act as a user in your shop** to diagnose a problem. A **banner** shows on screen the whole time.
3. **Every action is audited** showing both the Compass agent and the user they acted as.
4. Access **ends automatically** when the time is up — and you can **revoke** it at any moment, which ends any live support session immediately.

Without an active consent, support **cannot** act in your shop at all.
