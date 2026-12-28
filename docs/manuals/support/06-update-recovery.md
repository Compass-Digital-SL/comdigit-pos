# 06 — Update & recovery (desktop POS)

How the desktop POS protects till data across updates and crashes, and how to
recover a terminal. The durability guarantees are normative in
[`docs/architecture/sync-protocol.md` §7](../../architecture/sync-protocol.md)
and [ADR-0006](../../adr/0006-offline-first-pos-local-sqlite.md).

## Startup self-check

Every launch, before selling, the POS runs a self-check and reports the result
to the server (`/health`):

1. **Integrity** — `PRAGMA quick_check` on the local database.
2. **Journal cross-check** — every completed sale is also written to an
   append-only journal file. Any sale found in the journal but missing from the
   database (a crash between the two writes) is re-imported automatically.
3. **Receipt gap scan** — missing receipt numbers are flagged.
4. **Reprint prompt** — sales that committed but were not confirmed printed are
   offered for reprint.

A healthy terminal shows nothing unusual; the report is visible in the back
office terminal health view.

## Safe mode

If the database is corrupt (quick_check fails, or the file cannot be opened):

- the damaged file is **set aside for support** (not deleted);
- the POS **starts a fresh database and journal** so the shop keeps selling;
- the terminal shows a **Safe mode** notice.

Recover the preserved file with the support tools
([remote support & diagnostics](05-remote-support-and-diagnostics.md)). Already-
synced sales are safe on the server; unsynced sales in the damaged file are
recovered from the journal where possible.

## Pre-update backup

Before applying any app update the terminal **snapshots its database and
journal**, so a bad update can be rolled back with data intact.

## Signed updates

Updates are **signature-verified**. The updater refuses an unsigned or tampered
package and keeps the current version running. Update channels (staging → beta →
stable, plus security-only) are set per terminal from device config.

## Revoked terminal

When a terminal is revoked in the back office, at its next contact it **uploads
any unsynced sales the server still accepts, then clears its local database and
journal**. Use this for a lost or stolen PC.

> **Native recovery note (T21b).** The automated crash-loop durability test (50+
> power-pulls per reference device), the Windows installer and the end-to-end
> signed-updater check are completed in the native follow-up; this page
> describes the behaviour the shell implements.
