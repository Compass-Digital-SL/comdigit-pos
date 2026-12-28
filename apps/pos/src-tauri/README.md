# src-tauri — COMDIGIT POS desktop shell (Windows)

Native Tauri 2 layer that wraps the TypeScript POS shell in `apps/pos/src`.

## Layout

- `pos-store/` — **Tauri-free** durability core (Cargo workspace member): the
  SQLite store (`WAL`, `synchronous=FULL`), the fsync'd JSONL journal, pre-update
  backup and safe-mode file moves. Unit-tested with `cargo test -p pos-store` and
  driven by the crash-loop harness (`crash_writer` bin) — neither needs the
  built frontend or app icons, so both run in CI without a full Tauri build.
- `src/` — the Tauri app: `store` paths, the command layer (`commands.rs`)
  backing `apps/pos/src/storage/tauri-driver.ts`, and the signed updater
  (`updater.rs`, channel from device config; public key baked from
  `tauri.conf.json`).

## Not built by PR CI

The repo's main CI is Linux (ADR-0015). The native runtime is verified on a
Windows runner by `.github/workflows/pos-native.yml` (T21b):

- `cargo test -p pos-store` — native store-seam contract;
- `scripts/pos-crash-loop.ps1 -Iterations 50` — kill-during-write durability;
- `apps/pos/e2e-opfs` — the PWA OPFS driver against the same contract (Chromium);
- `apps/pos/e2e-tauri` — WebDriver shell + cold-start on the built app;
- `scripts/pos-updater-e2e.ps1` — the updater refuses a tampered/unsigned artifact.

The signed NSIS/MSI installer is produced by `release.yml` on a tag.

## Icons

Only the neutral placeholder `app-icon.png` is committed (replaced by real
branding before pilot, T37). The `icons/` set is generated from it at build
time (`pnpm dlx @tauri-apps/cli@2 icon app-icon.png`) and is git-ignored.

## Local build (developer machine with the Rust + Tauri toolchain)

```
pnpm --filter @comdigit/pos build
pnpm dlx @tauri-apps/cli@2 icon apps/pos/src-tauri/app-icon.png
cd apps/pos && pnpm dlx @tauri-apps/cli@2 build   # unsigned installer
```

Signing keys and the Windows code-signing certificate come from an offline/HSM
step at release time and are never stored in the repo or in CI (ADR-0015/0016).
Until the production certificate is ordered (T46), internal builds use a
self-signed certificate.
