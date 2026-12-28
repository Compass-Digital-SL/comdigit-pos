# 05 — Desktop POS

The till application for Windows PCs. It runs offline first: once set up, it
keeps selling through internet outages and power cuts, and catches up with the
back office when the connection returns.

## Install

1. Download the **COMDIGIT POS** installer from the link Compass Digital gave you
   and run it. It installs per machine; accept the Windows prompt.
2. Launch **COMDIGIT POS** from the Start menu. A PC on Windows 10 or 11 (64-bit)
   is required.

> On a tablet or phone, there is no app to install — open the POS web address in
> the browser and "Add to Home screen". It works the same way offline.

## Enrol this terminal

A terminal must be paired to your shop before it can sell.

1. In the back office, open **Terminals → Add terminal**. You get an 8-character
   **pairing code** (and a QR code) that is valid for 10 minutes.
2. On the POS, type the pairing code on the **Enrol this terminal** screen and
   press **Enrol** (or scan the QR).
3. The terminal downloads your products, prices and settings. This one-time
   download can take up to a minute on a slow line; selling is ready as soon as
   it finishes.

## Sign in with a PIN

Cashiers sign in with a **4–6 digit PIN**, checked on the terminal itself — it
works with no internet. After several wrong tries the PIN is locked for a short
time.

- **Lock the terminal:** press **Ctrl + L** (or **Switch cashier** in the header).
- **Auto-lock:** the terminal locks itself after a few idle minutes.
- **Switch cashier:** lock, then the next cashier enters their own PIN. On a
  shared till the PIN identifies who is serving.

## The sync indicator

The top-right badge shows the connection and how much is waiting to sync:

| Badge | Meaning |
|---|---|
| **All synced** (green) | Online, nothing pending |
| **N unsynced (age)** (amber) | Online or offline, N sales still to upload |
| **Offline** (red) | No connection — selling continues normally |
| **Update required** | The app must update; it keeps selling meanwhile |
| **Terminal revoked** | This terminal was removed; it uploads what it can, then clears its data |

## Keyboard shortcuts

The desktop POS is keyboard-first. Press **F1** at any time for the live list of
shortcuts (it always matches your terminal, including any custom keys). Common
ones: **F12** pay, **F7** return, **Ctrl + P** reprint, **Ctrl + L** lock.

To change a key, open **Keyboard shortcuts** in the header, press **Change** next
to an action, then press the new key. A key already used by another action is
refused. **F1** (help) cannot be changed.

See also: [update & recovery](../support/06-update-recovery.md).
