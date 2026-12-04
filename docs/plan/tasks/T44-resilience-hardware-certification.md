---
id: T44
title: Resilience and hardware certification
milestone: M7
fix_version: v0.7
size: L
components: [pos-desktop, pos-mobile, api, infra]
labels: [offline, hardware, performance]
depends_on: [T28, T29, T39]
prerequisites:
  - Full hardware lab from docs/architecture/hardware-certification.md, including UPS and switched power strip
  - Reference PCs (HDD, SSD, NVMe) and reference phones
jira: TBD
branch: feature/<jira>-resilience-hardware-cert
---
# T44 — Resilience and hardware certification

## Goal
Prove the offline and durability claims with honest evidence: chaos tests, **≥ 50 power pulls** per reference PC, phone battery death, long offline periods, version skew and restores. Run the **hardware certification lab**, publish the **Supported Hardware List**, and complete the full Playwright E2E suite (desktop and mobile).

## Read first
- docs/adr/0006, 0007, 0012
- docs/architecture/sync-protocol.md (§7, §8), hardware-certification.md, disaster-recovery.md

## Scope
**In:**
- **Chaos suite** (automated where possible):
  - network flaps;
  - server down for 1 h / 1 day;
  - **7 days offline** per terminal;
  - clock skew ± 1 day;
  - duplicate pushes and re-push after a **server restore to T-1h**;
  - N-1 client during a server upgrade;
  - quarantine and replay;
  - revoked device.
- **Power-pull protocol:** ≥ 50 pulls mid-sale per reference PC (HDD, cheap SSD, NVMe), with and without UPS; 10 battery deaths per reference phone. Each run records: sale present/absent, journal consistency, self-check result.
- **Hardware certification:** the P/B/S label and scanner protocols on every lab device; camera decode on reference phones.
- **Supported Hardware List** published in the customer manual.
- **Full E2E** (Playwright): every R1 journey at desktop and 360 px, keyboard-only POS flows (sale, return, reverse, shift close).
- **Reconciliation proof:** after all chaos runs, server totals equal terminal totals; **zero unexplained missing or duplicate sales**.

**Out:** new features; fixes larger than M size become follow-ups (blocking v1.0 if they break an exit criterion).

## Deliverables
- Chaos test suite (`tests/chaos/*`) and power-pull protocol scripts with run logs.
- Hardware lab results and the Supported Hardware List.
- Full Playwright E2E suite (desktop + 360 px, keyboard-only POS flows).
- Post-chaos reconciliation report.

## Acceptance criteria
- [ ] Chaos suite green; the sync matrix (§8) fully green.
- [ ] Power-pull results: no lost committed sale on SSD/NVMe; HDD results documented honestly (with the UPS recommendation if needed); no unrecoverable DB.
- [ ] Reconciliation after chaos: zero unexplained missing or duplicate sales.
- [ ] SHL published with Certified/Compatible/Not supported per device.
- [ ] Full E2E suite green in CI at desktop and mobile viewports; keyboard-only flows pass.

## Tests
- The suites themselves; raw run logs attached to the PR.

## Docs to update
- docs/architecture/hardware-certification.md (results), sync-protocol.md (matrix status)
- docs/manuals/customer/07-printers-and-hardware.md (SHL, UPS advice)
- docs/manuals/customer/15-troubleshooting-faq.md
- docs/manuals/developer/09-testing.md (chaos and E2E)
