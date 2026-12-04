# ADR-0004: Instance agent with signed, pull-based releases
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
Customer servers live on Compass cells and in many customer-owned cloud accounts. Push deploys (SSH from CI, e.g. Kamal) would need Compass to hold inbound access to every customer's server, and they don't scale across accounts. Updates must be safe, reversible and auditable.

## Decision
- Every server runs an **instance agent** (`apps/agent`). It is outbound-only; no inbound ports are needed for updates.
- **Release store:** Compass's Cloudflare R2 bucket holds versioned **release bundles** (container image tarballs, zstd-compressed, addressed by digest) and a **signed manifest per channel** (`staging`, `beta`, `stable`, `security-only`). Manifests are signed with an offline-held Ed25519/minisign key (cosign is acceptable). The agent embeds the public key and refuses unsigned or mismatched artefacts.
- **Update sequence per customer, inside that customer's maintenance window:**
  1. Download and verify.
  2. Take a pre-update backup of that customer's DB.
  3. Load images by digest.
  4. Run migrations.
  5. Swap that customer's container.
  6. Health check.
  7. **Automatic rollback** on failure (previous image; migrations are expand/contract, so rollback is safe).
- The agent also runs the **weekly restore test** (ADR-0014) and sends a **heartbeat** to the fleet console. The heartbeat carries versions, health, backup status and terminal-health counts, and **never business or personal data**.
- **Channel freeze:** the fleet console can freeze a channel, which stops every agent from applying a bad release.
- **Desktop POS:** the Tauri updater uses update manifests on the same store, per channel. **Android:** Google Play staged rollouts.
- **Staging uses the same path:** every merge to `main` publishes to `staging`, and Compass's staging cell updates itself through its agent.

## Consequences
- No SSH access needed for routine updates. Break-glass SSH stays documented, and customers can revoke it.
- Update bundles are larger than layered registry pulls. That's acceptable because servers sit in data centres.
- The release signing key is a crown jewel: it is kept offline and its rotation is documented in the security runbook.

## Alternatives considered
- **Kamal / SSH push:** needs inbound access to customer accounts. Rejected.
- **Watchtower-style auto-pull from a registry:** no signing, no maintenance windows, no migrations or rollback. Rejected.
- **Private container registry:** GHCR's Free-plan bandwidth limits make it unsuitable, and running a registry adds an attack surface. R2 bundles are simpler.
