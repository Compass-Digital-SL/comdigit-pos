---
id: T21
title: Desktop POS shell (Tauri + PWA)
milestone: M4
fix_version: v0.4
size: L
components: [pos-desktop]
labels: [offline, security, performance]
depends_on: [T11, T20]
prerequisites:
  - Windows code-signing certificate ordered (needed by T46; use self-signed for internal builds until then)
jira: TBD
branch: feature/<jira>-desktop-pos-shell
---
# T21 — Desktop POS shell (Tauri + PWA)

## Goal
The POS application shell: Tauri 2 desktop app (Windows) and PWA build from one codebase, with a durable local SQLite store, a sale journal, a startup self-check, pre-update backup, safe mode, the sync client, PIN login and lock, and the **keymap registry**.

## Read first
- docs/adr/0006, 0007, 0009, 0013
- docs/architecture/sync-protocol.md §2, §4, §7; pos-keymap.md; performance-budgets.md

## Scope
**In:**
- `apps/pos` (Vite + React 19 + TanStack Router), `apps/pos/src-tauri`.
- Local DB: native SQLite in Tauri (WAL, `synchronous=FULL`, Drizzle sqlite-proxy) / SQLite-WASM + OPFS in the PWA. Local schema migrations.
- **Journal:** fsync'd JSONL per business day (Tauri). For the PWA, a second OPFS file.
- **Startup self-check** (sync-protocol §7) and **safe mode**.
- **Pre-update local backup** (copy DB + journal before applying an app update).
- **Sync client:**
  - enrolment screen (code/QR);
  - background pull/push with backoff;
  - outbox;
  - status indicator (online/offline, unsynced count/age);
  - health reports;
  - handling of 410 wipe and 426 upgrade.
- Staff PIN login (offline verify), lock (`Ctrl+L`), auto-lock timeout, cashier switch.
- **Keymap registry:**
  - actions registered with default keys;
  - conflict detection;
  - per-terminal remap from settings;
  - `F1` overlay;
  - programmable POS keyboard mapping (key sequences).
- Update channels (Tauri updater with signature verification; channel from config).
- Windows installer (NSIS/MSI) build in the release workflow (signing hook ready).

**Out:** selling screen (T22), printing (T26), Android (T28).

## Deliverables
- `apps/pos` app shell and `apps/pos/src-tauri` (Rust): SQLite store, journal, self-check, safe mode, pre-update backup.
- `apps/pos/src/sync/*`: sync client, outbox, health reporter.
- `apps/pos/src/keymap/*`: keymap registry, F1 overlay, remap UI.
- Windows installer build in the release workflow (signing hook).

## Acceptance criteria
- [ ] Cold start ≤ 2.5 s on the reference PC with 100k products loaded.
- [ ] Enrol, pull snapshot (100k products), go offline, log in with PIN: all works without network.
- [ ] Kill the process during a write 50 times (automated): DB passes `quick_check`, journal and DB are consistent after self-check.
- [ ] A corrupted DB file triggers safe mode; selling continues into a fresh DB; the old file is preserved for support.
- [ ] Every shell action is in the keymap registry; `F1` shows the live map; a conflicting remap is refused.
- [ ] A revoked terminal wipes local data after pushing pending commands.
- [ ] The updater refuses an unsigned or tampered update.

## Tests
- Unit tests (sync client state machine, keymap), Tauri integration tests (WebDriver), a crash-loop durability script.

## Docs to update
- docs/manuals/customer/05-desktop-pos.md (create: install, enrol, PIN, lock, offline indicator, keyboard overlay)
- docs/manuals/developer/07-pos-client-and-sync.md (client side)
- docs/manuals/support/06-update-recovery.md (create: safe mode, pre-update backup)
