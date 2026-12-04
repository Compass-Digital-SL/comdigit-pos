# ADR-0003: Database per customer; Compass cells and self-owned servers
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
Compass charges a one-time licence fee with 3 free service months, and no subscriptions. The customer pays for hosting. The team requires **every customer to have their own database**, and each customer chooses between Compass-hosted and self-owned infrastructure. Cost per shop must stay very low.

## Decision
- **Every customer has their own PostgreSQL database.** No two customers ever share a database.
- Two hosting profiles share **one blueprint**:
  1. **Compass cell:** a Compass-owned VPS (reference: 8 GB / 4 vCPU) hosting about 25 customers. It runs one Postgres 18 cluster with **one database and one login role per customer** (`CONNECT` revoked from `PUBLIC`), and **one API+worker container per customer** holding only that customer's credentials. A shared admin UI container and Caddy route by hostname. The customer pays Compass a yearly hosting fee.
  2. **Self-owned:** the same stack with one customer, on a VPS in the customer's own cloud account (2 GB VPS for 1–2 locations, 4 GB for multi-location). The customer pays the provider directly.
- **Any Ubuntu LTS VPS works:** DigitalOcean (recommended), Vultr, Hetzner, AWS Lightsail, or Sri Lankan providers. A managed Postgres (Supabase, DigitalOcean Managed) is an optional profile for larger customers. Only standard Postgres features are used, so all of these work.
- Files go to S3-compatible storage. The default is the customer's (or Compass's, for cells) Cloudflare R2. MinIO or local disk is used for on-prem.
- **Data portability:** a customer can always get a full export of their own database.
- **Not used:** Supabase as default (Pro is $25+/mo per customer) and Vercel (Hobby forbids commercial use; per-member pricing).

## Consequences
- Strong isolation: database boundary + role boundary + process boundary, with RLS inside (ADR-0005).
- Cost: about $2 per customer per month on a cell; about $12–25 per month self-owned.
- Migrations run per database. The instance agent (ADR-0004) runs them customer by customer with per-customer rollback.
- Fleet tooling (ADR-0004, T39) is required to run many databases safely.

## Alternatives considered
- **Shared multi-tenant database:** cheapest, but the team rejected it in favour of their own DB per customer.
- **Supabase project per customer:** too expensive for small shops.
- **Customer-owned only:** Compass would have to manage dozens of accounts, and a lapsed card at the provider can take a shop offline.
