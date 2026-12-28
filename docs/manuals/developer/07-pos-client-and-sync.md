# 07 — POS client and sync (server side)

The server half of the normative sync protocol. This page documents what T20
ships; the terminal (POS client) half lands in T21. The protocol itself —
endpoints, conflict rules C1–C15, durability — is normative in
[`docs/architecture/sync-protocol.md`](../../architecture/sync-protocol.md); this
is the developer's guide to the `sync` module that implements it.

Module: `apps/api/src/modules/sync/*`. Contracts: `packages/contracts/src/sync.ts`.
Pure ordering/dedup/skew logic: `packages/core/src/sync.ts`. Schema:
`packages/db/src/schema/sync.ts` + `migrations/0014_sync.sql`.

## Endpoint families

**Device endpoints** `/sync/v1/*` are `public` in the route registry — they carry
no staff session. A terminal authenticates with its **device credential**, and
each handler verifies it. They are pinned in the reviewed public list in
`require-session.integration.test.ts`.

| Endpoint | Auth | Purpose |
|---|---|---|
| `POST /sync/v1/enrol` | pairing code + device public key | Issue credentials, activate the terminal |
| `POST /sync/v1/token` | refresh token | Rotate the access + refresh tokens |
| `GET /sync/v1/snapshot?scope=` | Bearer access token | Initial full load, paged |
| `GET /sync/v1/pull?scope=&cursor=` | Bearer access token | Deltas since a per-scope cursor, with tombstones |
| `POST /sync/v1/push` | Bearer access token | A batch of commands in `terminal_seq` order |
| `POST /sync/v1/health` | Bearer access token | Health report; response carries the wipe flag |
| `GET /sync/v1/config` | Bearer access token | Location, settings, keymap, feature registry |

**Back-office endpoints** `/sync/*` are ordinary staff-authed routes:

| Endpoint | Permission |
|---|---|
| `POST /sync/devices/:terminalId/pairing-code` | `sync.devices.manage` |
| `GET /sync/devices`, `GET /sync/devices/:terminalId` | `sync.health.read` |
| `POST /sync/devices/:terminalId/revoke` | `sync.devices.manage` |
| `GET /sync/quarantine`, `POST /sync/quarantine/:id/replay`, `.../void` | `sync.quarantine.manage` |
| `GET /sync/terminals/health` | `sync.health.read` |
| `GET` / `POST /sync/resync-epoch` | `sync.health.read` / `sync.resync` |

## Credentials (sync-protocol §2)

- A manager mints an 8-char **pairing code** (10-min TTL), stored as SHA-256.
- `enrol` consumes the code atomically and issues: a **refresh token** (90 days,
  stored only as SHA-256; rotating) and a short **access token** (15 min). The
  access token is an HMAC-signed compact token keyed on the server auth secret —
  stateless, so it is never stored. `tokens.ts` holds the primitives.
- `token` rotates both; overwriting the stored hash invalidates the previous
  refresh token.
- **Revoke** flips the credential to `revoked`. The next contact is handled so
  the device may push its pending commands exactly once; `health` then returns
  `wipe: true`, and every later call is `410`.

## Protocol versioning (§3)

`CURRENT_PROTOCOL` / `MIN_PROTOCOL` live in contracts; `isProtocolSupported`
decides. The server serves N and N-1; anything else → `426 Upgrade Required`.

## Pull and snapshot (§4)

`SCOPE_SOURCE` in `service.ts` maps each scope to its source table. Delta pull
orders rows by `row_version > cursor`; archived rows (where the table has
`archived_at`) come back as **tombstones**, live rows as full rows. The cursor
advances to the max `row_version` in the page. `stock` is filtered to the
device's location. `customers` (T31), a `settings` projection (T38) and
`promotions` (R2) are recognised scopes served empty until their owner lands.

## Push processing (§5)

`processPush` runs under a per-terminal advisory lock:

1. Apply any **overdue holds** first (`drainExpiredHolds`).
2. Compute the next expected `terminal_seq` (max applied/quarantined + 1).
3. Replays (`command_id` already stored) return the stored result as
   `duplicate` — no re-apply. Secondary dedup keys (`sale_id`,
   `(terminal_id, receipt_no)`) are partial unique indexes.
4. `planBatch` (core) classifies the batch + stored held seqs into
   apply / held / duplicate. The contiguous run applies in order; the first gap
   **holds** the rest and opens a `sequence_gaps` row with a 10-min window.
5. A fill within the window heals the gap (no incident). After the window,
   `drainExpiredHolds` applies the held commands and records a `sync.sequence_gap`
   audit incident for the manager.
6. Each command runs its registered **handler**; an unknown type or a thrown
   `QuarantineError` parks it in `sync_quarantine` (C13) — never lost.

### Command handlers

`handlers.ts` is the registry. T20 ships the framework plus `customer.upsert` and
`shift.*` as **stubs** (recorded + deduplicated, flagged with their owning task).
Later tasks register real handlers via `defaultRegistry.register(type, fn)`:
sales/returns → T23, shifts/cash → T25, customers/credit → T31, loyalty → T32,
rx → T34.

## Quarantine (§5 / C13)

Back office lists open items and resolves each: **fix-and-replay** (optionally
correct the payload, re-run the handler once — applies the parked command if it
now succeeds) or **void-with-reason**. Both are audited.

## Terminal health & resync epoch (§3, §7)

Terminals POST `/health`; the latest row per terminal feeds the back-office view
(unsynced count/age, version, clock offset, last self-check). After a server
restore an operator raises the **resync epoch** (`POST /sync/resync-epoch`);
terminals see the new epoch on pull/health and re-push everything newer than the
restore point — dedup makes the replay safe.

## Load testing

`apps/api/load/sync-load.k6.js` is a reduced k6 push/pull load test (200 VUs). It
is not in CI (k6 is not a repo dependency); run it against a staging cell with
pre-enrolled device tokens. T42 extends it into the full performance suite.

## Terminal (POS client) side — T21

The client half lives in `apps/pos/src` as pure, platform-agnostic TypeScript,
behind seams so the same logic runs under Tauri (desktop) and the PWA:

- **`sync/`** — the client state machine (`client.ts`) drives enrol → snapshot →
  pull → push → health over a `SyncTransport` seam (`http-transport.ts` is the
  real fetch client). `outbox.ts` holds completed commands in `terminal_seq`
  order and batches them (≤ 200 / ≤ 1 MB); `backoff.ts` spaces retries.
  Protocol edges: **401** rotates the token once; **410** does one final push
  then wipes; **426** stays sellable and stops syncing. `status()` feeds the
  online/offline + unsynced-count/age badge.
- **`storage/`** — the `StorageDriver` seam plus the startup **self-check** and
  **safe mode** orchestration (`self-check.ts`, §7) and the pre-update backup.
  The in-memory driver backs the unit tests; the native SQLite (Tauri) and
  SQLite-WASM/OPFS (PWA) drivers implement the same seam (T21b, below).
- **`auth/`** — offline PIN: `pin-kdf.ts` (PBKDF2-SHA-256 via WebCrypto, device
  pepper; argon2id available via `hashPinArgon2id`, `verifyPin` dispatches on the
  stored `kdf` tag — ADR-0009), `pin-guard.ts` lockout,
  `session-lock.ts` lock / auto-lock / cashier switch, `pin-store.ts` per-device
  verifier (populated from the `staff` pull).
- **`keymap/`** — the keymap registry (`registry.ts`) with build-time conflict
  detection, per-terminal remap, and the live `F1` overlay; defaults in
  `default-map.ts` mirror `pos-keymap.md`.
- **`app/`** — the Vite + React 19 + TanStack Router shell (PWA manifest +
  service worker in `public/`).

## Native + PWA storage drivers (T21b)

Both drivers back the same `StorageDriver` seam, so the self-check, safe mode and
pre-update backup logic in `storage/self-check.ts` is written once and runs
unchanged on each platform. `selectStorageDriver()` picks one at boot
(`bootstrapPosRuntime`): Tauri → native, else OPFS → PWA, else the in-memory
fallback (ADR-0006).

- **Native (`storage/tauri-driver.ts` → `apps/pos/src-tauri`).** A thin
  `invoke` bridge to the Rust command layer (`commands.rs`). The durability core
  is the **Tauri-free `pos-store` crate**: `Store` opens SQLite with
  `journal_mode=WAL` + `synchronous=FULL`; a completed sale is written
  **journal-line fsync first, then the DB commit**, so a crash between the two
  leaves a journal-only sale the self-check re-imports, and a torn WAL frame
  never fails `quick_check`. Safe mode closes the connection, moves the corrupt
  file aside (support, T40) and reopens a fresh store; the pre-update backup
  checkpoints the WAL and copies the DB + journal aside.
- **PWA (`storage/opfs-driver.ts` + `opfs-worker.ts`).** SQLite-WASM on the
  `opfs-sahpool` VFS plus a second OPFS journal of fsync'd (`FileSystemSyncAccess
  Handle.flush()`) JSONL lines, both in a worker (OPFS sync handles are
  worker-only). Needs a cross-origin-isolated context — `vite.config.ts` and
  `public/_headers` set COOP/COEP.
- **Updater (`src-tauri/src/updater.rs`).** The Tauri updater verifies every
  artifact's signature against the public key baked into `tauri.conf.json`; an
  unsigned or tampered artifact is refused before install. The release
  **channel** (staging/beta/stable/security-only) is substituted into the
  endpoint from device config. `install_update` takes the pre-update backup
  first.

**Verification (Windows/Chromium CI, not Linux PR CI; ADR-0015).**
`pos-store` unit tests + the 50× crash-loop (`scripts/pos-crash-loop.ps1`) run on
the Windows runner; the OPFS driver proves the shared contract in Chromium
(`apps/pos/e2e-opfs`); the WebDriver suite (`apps/pos/e2e-tauri`) covers the
shell + cold-start on the built app; `scripts/pos-updater-e2e.ps1` exercises the
good-vs-tampered updater; the signed NSIS/MSI installer is built by
`release.yml` on a tag. All are wired in `.github/workflows/pos-native.yml`.
