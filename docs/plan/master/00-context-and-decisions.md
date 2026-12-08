<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 0. Context and decisions

Compass Digital keeps receiving POS orders (offline billing is a must; online is required) and some e-commerce/web orders. Today each one is custom development.

**Goal: one configurable platform, COMDIGIT POS, so a new customer is delivered by configuration, not development.**
- Modules are switched on per customer.
- Branding is applied through settings.
- POS terminals (desktop and phone), back office, and later e-commerce and websites share **one backend and one database per customer** (a single source of truth).

**Decisions locked through brainstorming:**

| Topic | Decision |
|---|---|
| Strategy | **Retail first, design wide, build narrow.** Foundations that are expensive to change are locked in R1. R1 must be proven by pilot shops before we expand. |
| Release 1 scope | Retail core **plus**: serial/IMEI + warranty · decimal qty, unit conversion and wholesale prices · customer credit, quotations and A4 VAT invoices · purchasing (PO/GRN) and multi-location transfers · **loyalty programme** · **phone billing (Android app / iPhone PWA), camera scanning, receipts by WhatsApp/SMS, Bluetooth printers** · **batch/expiry tracking** · **cosmetics** and **pharmacy (NMRA)** templates |
| Expansion | R2 Retail Plus → R3 Grocery & Supermarket → R4 Hospitality → R5 Commerce |
| Databases | **Every customer has their own separate database; nothing is shared between customers.** The customer chooses where it runs (§3): **Compass-hosted** (Compass servers, yearly hosting fee) or **self-owned** (their own cloud account). Same app, same updates. |
| Business model | One-time licence fee and 3 free service months. **No subscriptions.** Compass-hosted customers pay a yearly hosting fee; self-owned customers pay their cloud provider directly. |
| DR | No paid add-ons. Self-hosted Postgres with WAL-G gives point-in-time recovery almost for free (§10). |
| GitHub | Free plan, private repo, with compensating controls (§15). |
| POS clients | **Desktop:** Tauri app (Windows), keyboard-first. **Phone/tablet:** Tauri **Android** app, plus a **PWA** for iPhone/browser. All built from one codebase. |

**Changes from your original stack:**
- **Supabase is optional**, not the default. Plain Postgres in a container is cheaper per customer, and we use only standard Postgres features, so Supabase or DigitalOcean Managed Postgres stay available.
- **Vercel isn't used** (Hobby bans commercial use).
- **DigitalOcean is the recommended host, not required.** The blueprint runs on any Ubuntu LTS VPS, including Sri Lankan hosts, which helps with PDPA.

---

