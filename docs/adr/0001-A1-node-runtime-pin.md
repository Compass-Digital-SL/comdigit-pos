# ADR-0001-A1: Node.js runtime pin (24 LTS vs 26 LTS)
- **Status:** Accepted
- **Date:** 2026-12-04
- **Amends:** ADR-0001 (Runtime row) — confirms the original choice with evidence.

## Context
ADR-0001 chose Node.js 26 LTS with Node 24 LTS as the pre-agreed fallback, and
set the rule: *"If any critical dependency fails on Node 26 or TypeScript 7, we
switch to that row's fallback."*

The dev machine's default runtime is Node 24.15. To evaluate Node 26 the spike
downloaded the official **Node v26.14.0** Windows x64 build and ran the
Prototype A workload under it directly.

## Evidence (Node v26.14.0, 2026-12-04)
- `node:sqlite` (native SQLite) works identically to Node 24.
- Prototype A benchmark (100k products / 300k barcodes / 100k scans,
  WAL + `synchronous=FULL`): in-memory scan→lookup **p95 0.001 ms**, prepared
  SELECT **p95 0.051 ms**, `quick_check` ok — well under the 50 ms budget.
- Prototype A power-pull: `quick_check`/`integrity` ok, 0 torn rows — PASS.

**No critical dependency failed on Node 26** in the paths exercised. The ADR's
fallback trigger was therefore not met.

## Decision
Pin **Node 26 LTS** for v1.0 — the original ADR-0001 choice, now backed by
evidence on the riskiest local path. Node 24 LTS (→ Apr 2028) remains the
documented fallback if a blocker appears later.

The **full dependency tree** (Fastify, Drizzle, Better Auth, pg-boss,
`@node-rs/argon2` native binding) is installed and exercised on Node 26 for the
first time in **T02** (scaffold) and gated in **T03** CI. If any of those fails
to build/run on 26, that task takes the Node 24 fallback and raises a follow-up
amendment — per ADR-0001's "never run mixed runtimes" rule.

## Consequences
- CI images and the local toolchain target Node 26.
- The dev machine's system Node (24) is independent of the project pin; use a
  version manager (or the downloaded 26 build) for parity until the team upgrades.
