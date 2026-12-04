# Architecture Decision Records

ADRs record the locked decisions behind COMDIGIT POS. **Do not change a decision in code without first changing its ADR.** To change one, add a new ADR with status `Proposed` that *supersedes* the old one, and get approval.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-technology-stack-and-version-policy.md) | Technology stack and version policy | Accepted. Versions are provisional until T01 confirms them. |
| [0002](0002-modular-monolith.md) | Modular monolith, no microservices | Accepted |
| [0003](0003-database-per-customer-hosting-profiles.md) | Database per customer; Compass cells and self-owned servers | Accepted |
| [0004](0004-instance-agent-signed-pull-releases.md) | Instance agent with signed, pull-based releases | Accepted |
| [0005](0005-multi-tenant-capable-data-model-rls.md) | Multi-tenant-capable data model with RLS defence in depth | Accepted |
| [0006](0006-offline-first-pos-local-sqlite.md) | Offline-first POS on local SQLite; durability policy | Accepted |
| [0007](0007-sync-protocol-and-conflict-rules.md) | Sync protocol and conflict resolution rules | Accepted |
| [0008](0008-shared-domain-core-money-quantities.md) | Shared domain core; money and quantity representation | Accepted |
| [0009](0009-identity-staff-auth-device-pin.md) | Staff auth (Better Auth), device enrolment and PIN | Accepted |
| [0010](0010-licensing-and-service-periods.md) | One-time licence, service periods, no subscriptions | Accepted |
| [0011](0011-card-and-online-payment-flows.md) | Card terminal flows, PaymentTerminal adapter, online payment state machine | Accepted |
| [0012](0012-printing-and-hardware-abstraction.md) | Printing and hardware abstraction | Accepted |
| [0013](0013-mobile-pos-and-digital-receipts.md) | Phone POS (Tauri Android + PWA), camera scanning, digital receipts | Accepted |
| [0014](0014-backups-and-disaster-recovery.md) | Backups and disaster recovery targets | Accepted |
| [0015](0015-ci-cd-and-release-channels.md) | CI/CD and release channels on GitHub Free | Accepted |
| [0016](0016-security-baseline-and-supply-chain.md) | Security baseline (ASVS L2) and supply chain | Accepted |
| [0017](0017-modules-templates-config-as-code.md) | Feature modules, templates, configuration as code, no forks | Accepted |
| [0018](0018-regulatory-compliance-approach.md) | Regulatory compliance: VAT invoices, PDPA, NMRA | Accepted |

Template for new ADRs:

```markdown
# ADR-NNNN: Title
- **Status:** Proposed | Accepted | Superseded by ADR-XXXX
- **Date:** YYYY-MM-DD
## Context
## Decision
## Consequences
## Alternatives considered
```
