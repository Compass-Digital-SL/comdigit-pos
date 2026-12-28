# src-tauri — COMDIGIT POS desktop shell (Windows)

Native Tauri 2 layer that wraps the TypeScript POS shell in `apps/pos/src`.

**Not built by PR CI.** The repo's CI is Linux-only and Windows/native builds are
tag-only in `.github/workflows/release.yml` (ADR-0015). This crate is a
**scaffold**; the following are completed and verified on a Windows runner in the
**T21b** follow-up:

- durable SQLite (`WAL`, `synchronous=FULL`) + fsync'd JSONL journal in one
  transaction (`store.rs`, `journal.rs`);
- startup self-check / safe mode wired to the TS orchestrator
  (`apps/pos/src/storage/self-check.ts`);
- the automated 50× kill-process crash-loop durability script;
- Tauri WebDriver integration tests;
- the signed updater end-to-end (refuses unsigned/tampered artifacts) and the
  NSIS/MSI installer produced by the release workflow.

## Local build (developer machine with the Rust + Tauri toolchain)

```
pnpm --filter @comdigit/pos exec tauri dev     # run the desktop app
pnpm --filter @comdigit/pos exec tauri build   # produce an unsigned installer
```

Signing keys and the Windows code-signing certificate come from an offline/HSM
step at release time and are never stored in the repo or in CI (ADR-0015/0016).
Until the production certificate is ordered (T46), internal builds use a
self-signed certificate.
