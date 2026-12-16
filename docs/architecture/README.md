# Architecture docs

These describe **how** COMDIGIT POS is built. The **why** lives in `docs/adr/`. On conflict, the master plan wins, then ADRs, then these docs. A task that changes the architecture updates the relevant doc in the same PR.

| Doc | What it covers | Primary tasks |
|---|---|---|
| [file-map.md](file-map.md) | Where code, schema, routes, auth, config and env vars live | all |
| [overview.md](overview.md) | System context, components, modules, request flow | all |
| [hosting-and-cells.md](hosting-and-cells.md) | Cells, self-owned servers, isolation, provisioning, agent update flow | T04, T06, T39 |
| [data-model.md](data-model.md) | Conventions, entities per module, ledgers, RLS template | T04, T08, T13, T17 |
| [sync-protocol.md](sync-protocol.md) | POS ↔ server sync, commands, cursors, **conflict rules (normative)** | T20–T25 |
| [security.md](security.md) | ASVS L2 checklist and owning tasks | all |
| [incident-response.md](incident-response.md) | Severity, roles, runbooks | T43 |
| [disaster-recovery.md](disaster-recovery.md) | Backups, RPO/RTO, restore procedures | T06, T39 |
| [performance-budgets.md](performance-budgets.md) | Budgets and how each is measured | T42, all |
| [hardware-certification.md](hardware-certification.md) | Lab, test protocol, Supported Hardware List | T26–T28, T44 |
| [modules-and-templates.md](modules-and-templates.md) | Module registry, dependencies, the 9 templates | T10, T38 |
| [pos-keymap.md](pos-keymap.md) | Default keyboard map for the desktop POS | T21, T22 |
| [regulatory.md](regulatory.md) | VAT invoice, PDPA, NMRA requirements and sign-off gates | T14, T30, T34, T43 |
