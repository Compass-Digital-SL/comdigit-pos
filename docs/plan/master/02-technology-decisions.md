<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 2. Technology decisions

T01 is a **validation spike**. It scores maturity, maintenance, security history, licence and compatibility, then locks versions in ADR-0001. Every choice has a pre-agreed fallback.

| Area | Choice | Fallback |
|---|---|---|
| Runtime | Node.js 26 LTS | Node 24 LTS (supported to Apr 2028) |
| Language | TypeScript 7 | TypeScript 6 |
| Monorepo | pnpm workspaces + Turborepo | — |
| API | Fastify 5 + Zod 4 + OpenAPI (about 1.5× Express 5 throughput) | Hono |
| Architecture | Modular monolith; worker in the same image (§4) | — |
| Database | PostgreSQL 18, one database per customer | Postgres 17 |
| ORM | Drizzle ORM (server Postgres, and the POS's SQLite via `sqlite-proxy`) | Kysely |
| Staff auth | Better Auth inside the API (argon2id, sessions, TOTP) | Custom auth on `@node-rs/argon2` |
| POS auth | Device enrolment + cashier PIN, verified offline | — |
| Jobs / realtime | pg-boss · SSE fed by LISTEN/NOTIFY | — |
| Back office | Next.js 16, React 19, Tailwind v4, shadcn/ui, TanStack Query/Table, next-intl, PWA | — |
| POS app | Vite + React 19 + TanStack Router · **Tauri 2 desktop (Windows)** · **PWA for mobile** (R1). Native **Tauri 2 Android** app deferred to a later release (ADR-0013-A1) | Electron (desktop) / Capacitor (Android) |
| POS local DB | SQLite: native in Tauri desktop (WAL/FULL); SQLite-WASM/OPFS in the PWA | IndexedDB, PWA only |
| Camera scanning | `BarcodeDetector` + ZXing-WASM (PWA) · Tauri barcode-scanner plugin returns with the Android app | — |
| Printing | Own Rust plugin (desktop): Windows spooler RAW, TCP 9100, serial/COM (includes Bluetooth COM) · PWA: **HTML print preview** (R1), Web Bluetooth (BLE)/WebUSB where supported. Android Bluetooth Classic SPP deferred (ADR-0013-A1) | Community `tauri-plugin-thermal-printer` |
| Sync | Custom outbox + delta pull (§6) | — |
| Shared logic | `packages/core`: pure TypeScript for money, tax, pricing, discounts, loyalty, numbering, barcodes | — |
| Files | S3-compatible: Cloudflare R2 (no egress fees) / MinIO / local disk | — |
| Backups | WAL-G (continuous WAL + base backups) to R2, plus nightly per-database `pg_dump` | pgBackRest |
| Runtime and ops | Docker Compose on Ubuntu LTS · Caddy · Cloudflare · **instance agent** (§3) | — |
| Quality | Biome 2, Vitest 4, Playwright (desktop and mobile viewports), fast-check, k6 | ESLint |
| Observability | Sentry (environment per instance, PII scrubbed), Uptime Kuma | — |
| Messaging | Adapters, with the customer's own credentials: SMTP/Resend/Brevo, a Sri Lankan SMS gateway. WhatsApp **share/deep link** in R1; **WhatsApp Business API** in R2 | — |

---

