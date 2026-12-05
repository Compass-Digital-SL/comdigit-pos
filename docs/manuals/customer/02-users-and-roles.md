# 2. Users, roles and sign-in

> **Status:** sign-in, two-factor authentication and password reset are written here (T07). Roles and permissions (T09), staff invitations (T12), POS PINs and manager override (T20–T21) are added to this chapter by those tasks. Screenshots are added in T45.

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
