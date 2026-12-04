# ADR-0001-A1: Node.js runtime pin (24 LTS vs 26 LTS)
- **Status:** Proposed
- **Date:** 2026-12-04
- **Amends:** ADR-0001 (Runtime row)

## Context
ADR-0001 chose Node.js 26 LTS with Node 24 LTS as the pre-agreed fallback, and
set the rule: *"If any critical dependency fails on Node 26 or TypeScript 7, we
switch to that row's fallback."*

In the T01 spike the dev machine had **only Node 24.15.0 installed**, and no
Node 26 runtime was available to validate against. So Node 26 was **not tested
and did not fail** — it was simply **not exercised**. The ADR's stated trigger
for taking the fallback (a dependency *failing* on 26) was therefore never
evaluated. Pinning the fallback silently would misrepresent the evidence, which
is why this is a proposal, not a locked change.

What *was* validated this session ran on Node 24: `node:sqlite` (native SQLite)
drove the Prototype A benchmark and power-pull tests, both passing comfortably.

## Decision (proposed)
Pin **Node 24 LTS** for v1.0, for these reasons:
1. Node 24 is an LTS line supported to **Apr 2028**, covering the v1.0 lifecycle.
2. It is what the team's machine already runs; native modules (`@node-rs/argon2`,
   SQLite bindings) have the broadest support on 24 today.
3. The project rule "never run mixed runtimes" means the pin should match the
   validated runtime, and 24 is the one we validated.

Node 26 is re-evaluated at the first **runtime-upgrade task** (its own ADR
amendment, per ADR-0001's runtime-upgrade policy), once a 26 runtime is
provisioned in CI and the native-module matrix is confirmed on it.

## Alternative
Defer the pin: stand up Node 26 in CI, run the full matrix + Prototype A/D on it,
and only then choose. Rejected for v1.0 scheduling — 24 LTS is a safe, dated
floor and the upgrade path to 26 is a planned task, not a rewrite.

## Action for the team
Confirm pinning Node 24 LTS for v1.0 (accept this amendment), **or** ask for the
Node-26 validation to be scheduled before T02 locks the toolchain.
