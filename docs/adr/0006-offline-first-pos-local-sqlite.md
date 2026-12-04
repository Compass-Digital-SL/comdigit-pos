# ADR-0006: Offline-first POS on local SQLite; durability policy
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
Shops face internet outages and power cuts. Billing must never wait for the network. Browser storage (IndexedDB) commits with "relaxed" durability by default in Chromium, so a power cut can lose just-committed data. The team asked for honest guarantees, not promises.

## Decision
- Every terminal (Windows desktop, Android phone, PWA) keeps a **local SQLite** database. It holds everything needed to sell: catalog, prices, taxes, MRPs, batches, serials in stock, customers, loyalty and credit snapshots, users and PIN hashes, settings, device profile and keymap.
  - **Tauri (desktop and Android):** native SQLite with `journal_mode=WAL` and `synchronous=FULL`, accessed through a small Rust command layer.
  - **PWA:** SQLite-WASM on OPFS (`opfs-sahpool` VFS) in a worker.
  - **One schema and query layer:** Drizzle `sqlite-proxy` over both.
- **A sale is complete only after its local transaction commits.** Only then is the receipt printed or shared.
- **Journal:** the desktop (Tauri) app also appends every completed sale to an append-only JSONL file (fsync per write) as a second copy. The R1 **PWA** has no filesystem journal — it relies on SQLite-WASM/OPFS alone, which raises the stakes on the iOS OPFS risk below (see ADR-0013-A1: mobile is PWA-only in R1). The native Android app regains the JSONL journal when it returns.
- **Startup self-check:**
  - `PRAGMA quick_check`.
  - Journal ↔ DB reconciliation (sales found only in the journal are re-imported).
  - Receipt-sequence gap detection.
  - "Committed but not printed" sales get a reprint prompt.
  - Unsynced age is shown.
- **Before every app update** the terminal snapshots its local DB. **Safe mode** starts without devices or plugins so data can be recovered.
- **What we promise (honest wording):** completed sales survive a power cut **when the disk honours flush commands**. We do **not** claim a sale can never be lost; we provide detection, recovery procedures and hardware certification (T44: at least 50 power pulls per reference device).
- Minimum hardware: Windows 10/11 64-bit (Tauri requires WebView2, so Windows 7 is unsupported); Android 9+ with 3 GB RAM.

## Consequences
- Native Rust code is needed for storage on Tauri, and it is covered by the T01 spike.
- Storage is the same on every platform, so business logic is written once.

## Alternatives considered
- **IndexedDB (Dexie):** relaxed durability, and a different query model from the server. It's kept only as a fallback for browsers without OPFS.
- **PowerSync / ElectricSQL:** an extra service per customer server, and a poor fit for command-validated writes.
