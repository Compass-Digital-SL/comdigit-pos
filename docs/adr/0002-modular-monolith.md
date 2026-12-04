# ADR-0002: Modular monolith, no microservices
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
The team asked whether microservices fit this product. Each customer runs on a small server, a $12 VPS when self-owned or about 1/25th of a cell. The team is small and performance is the top priority.

## Decision
- One deployable **API image** structured as a **modular monolith**. Bounded-context modules: identity, tenancy, access, licensing/settings, catalog, pricing, inventory, purchasing, sales, payments, shifts, customers/credit, loyalty, pharmacy, reporting, notifications/receipts, integrations, sync, audit, platform, files.
- Each module owns its routes, services, Drizzle schema files and tables. **Cross-module calls go through the module's public service interface or through outbox events.** Lint import rules forbid reaching into another module's internals or tables.
- The same image runs in **roles** (`ROLES=api`, `ROLES=worker`, or both for small instances). A busy role can scale out with no code split.
- Background work (emails, SMS, imports, reports, image processing, webhooks later) runs on pg-boss in the worker role.

## Consequences
- One process per customer to deploy, monitor and back up, so RAM stays low (target ≤ 200 MB per customer API+worker at idle).
- In-process calls with no network hops; one database transaction covers a whole sale.
- Module boundaries must be policed in code review and by lint, or the monolith turns into a big ball of mud.

## Alternatives considered
- **Microservices:** multiply containers, RAM, network latency and distributed transactions on every small customer server. Rejected.
- **Serverless functions:** cold starts, and they can't run inside a customer-owned VPS. Rejected.
