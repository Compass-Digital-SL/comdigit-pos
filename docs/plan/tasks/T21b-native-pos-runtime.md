---
id: T21b
title: Desktop POS native runtime (storage, durability, updater, installer)
milestone: M4
fix_version: v0.4
size: L
components: [pos-desktop]
labels: [offline, security, performance]
depends_on: [T21]
prerequisites:
  - T21 (#41) merged — this task wires the native/PWA drivers into the storage seam, sync and journal code that T21 lands.
  - A Windows CI runner available in the release workflow (installer, Tauri WebDriver, signed-updater E2E).
  - Updater signing keypair generated; secret `TAURI_UPDATER_PRIVATE_KEY` set. Windows code-signing: self-signed for internal builds until the certificate from T46 arrives (`WINDOWS_CERT_THUMBPRINT`).
branch: feature/T21b-native-pos-runtime
---
# T21b — Desktop POS native runtime (storage, durability, updater, installer)

## Goal
Complete the T21 shell by replacing its pure-TS seams with the real native and PWA
implementations, and proving the durability, recovery, updater and performance
acceptance criteria that T21 authored but could not verify in Linux PR CI. After
this task the POS runs on a durable native SQLite store (and a PWA OPFS store),
survives power loss, recovers a corrupted database into safe mode, refuses a
tampered update, and ships as a Windows installer — all exercised in CI on a
Windows runner.

## Why this is a separate task
T21 was split like T11→T11b: its PR is the CI-verifiable TS/React + PWA foundation
(sync client, PIN, keymap, self-check/safe-mode logic, storage **seam**), green on
Linux. The native work needs a Windows runner and real filesystem behaviour, so it
is isolated here. See `docs/plan/handoffs/T21.md` ("Decisions / deviations" and
"Follow-ups").

## Read first
- `docs/plan/handoffs/T21.md` — the seams this task fills (`src/storage` driver seam,
  `src/sync`, `apps/pos/src-tauri` scaffold, `pin-kdf.ts` argon2 seam).
- docs/adr/0006, 0007, 0009, 0013
- docs/architecture/sync-protocol.md §2, §4, §7 (self-check, health, 410/426);
  performance-budgets.md
- ADR-0015 (CI is Linux; Windows/native builds are tag-only) — this task adds the
  Windows runner job.

## Scope
**In:**
- **Native SQLite driver** (Tauri): WAL mode, `synchronous=FULL`, Drizzle
  sqlite-proxy, implementing T21's `StorageDriver` seam. Local schema migrations run
  natively.
- **PWA storage driver:** SQLite-WASM + OPFS implementing the same seam.
- **Journal:** real fsync'd JSONL per business day (Tauri); the second OPFS journal
  file for the PWA.
- **Self-check + safe mode on real files:** wire T21's logic to the native store —
  `quick_check`, journal/DB reconciliation, corrupt-file detection, fresh-DB
  fallback with the old file preserved for support.
- **Pre-update local backup:** copy DB + journal before an app update, natively.
- **Tauri updater:** signature verification against the bundled public key; channel
  from config; refuses unsigned/tampered artifacts.
- **Windows installer:** NSIS/MSI build in the release workflow on a Windows runner,
  with the code-signing hook wired (self-signed until T46's certificate).
- **PIN KDF:** optional argon2id swap-in via the `pin-kdf.ts` seam (keep PBKDF2 as
  the fallback; ADR-0009 allows either).
- **Automated durability + E2E:** crash-loop script, Tauri WebDriver tests, signed-
  updater E2E, cold-start measurement — all in CI on the Windows runner.

**Out:** selling screen (T22), printing (T26), Android (T28). PIN distribution from
the `staff` pull (tracked as the T21/T20 follow-up) stays separate.

## Deliverables
- `apps/pos/src-tauri` (Rust): native SQLite store, fsync'd journal, self-check,
  safe mode, pre-update backup, updater with signature verification.
- Native + PWA `StorageDriver` implementations behind T21's seam.
- `scripts/pos-crash-loop.*`: automated kill-during-write durability harness.
- Tauri WebDriver test suite + signed-updater E2E.
- Release workflow: Windows-runner job building a signed NSIS/MSI installer.
- Cold-start benchmark run + recorded result.

## Acceptance criteria
*(the four T21 deferred ACs, now verified, plus the native wiring)*
- [ ] Cold start ≤ 2.5 s on the reference PC with 100k products loaded (measured on
      the native build).
- [ ] Kill the process during a write 50 times (automated): DB passes `quick_check`;
      journal and DB are consistent after self-check.
- [ ] A corrupted DB file triggers safe mode on a real file; selling continues into a
      fresh DB; the old file is preserved for support.
- [ ] The updater refuses an unsigned or tampered update (E2E).
- [ ] Native SQLite (WAL + `synchronous=FULL`) and PWA OPFS drivers both satisfy the
      storage-seam contract tests.
- [ ] The release workflow produces a Windows installer (signed; self-signed
      acceptable until T46).

## Tests
- Driver contract tests against both the native and OPFS drivers.
- Crash-loop durability script (50× kill), run in CI on Windows.
- Tauri WebDriver integration tests (enrol → pull → offline → PIN login on the real
  shell).
- Signed-updater E2E (good update applies; tampered/unsigned refused).
- Cold-start benchmark asserting the ≤ 2.5 s budget.

## Docs to update
- docs/manuals/support/06-update-recovery.md (safe mode and pre-update backup, now
  with the real native behaviour).
- docs/manuals/developer/07-pos-client-and-sync.md (native/PWA storage drivers,
  journal, updater verification).
- docs/architecture/performance-budgets.md (record the measured cold-start number).

## Carried-over follow-ups from T21
- PIN distribution: populate `PinStore` from the `staff` pull (argon2id over staff) —
  needs the T20 staff payload to carry per-device hashes (tracked under T21/T20).
- `/config` keymap + feature overrides applied into the registry/feature gate (T38).
