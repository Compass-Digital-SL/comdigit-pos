# e2e-tauri — desktop shell WebDriver suite (T21b)

Drives the **built** COMDIGIT POS desktop app through `tauri-driver` (WebView2 /
Edge WebDriver) on a Windows runner. Covers the shell boot + startup self-check,
the cold-start budget, a clean re-launch, and the signed-updater scenarios.

Deliberately **not** a pnpm workspace package, so the Linux PR suite is
untouched (ADR-0015). The `app-e2e` job of `.github/workflows/pos-native.yml`
installs the runner on demand:

```powershell
cargo install tauri-driver --locked
pnpm --filter @comdigit/pos build
pnpm dlx @tauri-apps/cli@2 icon apps/pos/src-tauri/app-icon.png
cd apps/pos; pnpm dlx @tauri-apps/cli@2 build
$env:POS_TAURI_APP_BINARY = "...\target\release\comdigit-pos.exe"
pnpm dlx @wdio/cli@9 wdio apps/pos/e2e-tauri/wdio.conf.cjs
```

- `specs/shell.e2e.cjs` — boot to ready, cold-start ≤ 2.5 s (`pos:shell-ready`
  mark), clean re-launch (no safe-mode banner).
- `specs/updater.e2e.cjs` — runs only when `POS_UPDATE_EXPECT` is set by
  `scripts/pos-updater-e2e.ps1`: the signed update applies, the tampered one is
  refused.

The PWA OPFS driver proves the same storage-seam contract in Chromium under
`apps/pos/e2e-opfs` (runs on Linux).
