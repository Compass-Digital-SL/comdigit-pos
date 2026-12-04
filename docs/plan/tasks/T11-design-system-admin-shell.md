---
id: T11
title: Design system and admin shell
milestone: M2
fix_version: v0.2
size: L
components: [admin]
labels: [mobile, performance, security]
depends_on: [T07, T10]
prerequisites: []
jira: TBD
branch: feature/<jira>-design-system-admin-shell
---
# T11 — Design system and admin shell

## Goal
A responsive, keyboard-friendly design system (`packages/ui`) and the Next.js admin shell: auth screens, navigation driven by capabilities, `Ctrl+K`, a camera-scan component, PWA, i18n and the typed SDK, all within the performance budgets.

## Read first
- CLAUDE.md §3 (UI rules)
- docs/architecture/performance-budgets.md (admin), security.md (CSP)

## Scope
**In:**
- `packages/ui`: Tailwind v4 tokens (theme-able for branding), shadcn/ui components, layout primitives with **phone (360 px), tablet and desktop** variants, data table (TanStack Table, virtualised), form kit (react-hook-form + Zod), money/qty inputs (minor units), toasts, dialogs.
- **Hotkeys:** a registry + `Ctrl+K` command palette + arrow navigation in lists.
- **Camera scan component** (`BarcodeDetector` + ZXing-WASM fallback, continuous mode, torch).
- `packages/i18n` (next-intl catalogs, `en` complete; `si`/`ta` scaffolding).
- `apps/admin`: auth screens (T07 flows incl. 2FA), app shell (sidebar → bottom nav on phone), capability-driven navigation, tenant/location switcher, empty dashboard.
- PWA (installable, offline shell).
- `packages/sdk` generated client + TanStack Query hooks.
- Strict nonce-based CSP.

**Out:** feature pages (their tasks).

## Deliverables
- A Storybook or Ladle catalogue for `packages/ui` (cheap, local).
- Playwright smoke at desktop, tablet and 360 px.

## Acceptance criteria
- [ ] Every shell screen works at 360 px, tablet and desktop (Playwright screenshots in the PR).
- [ ] The whole shell is usable by keyboard only; `Ctrl+K` finds every navigable page.
- [ ] Navigation hides modules or pages the user lacks capability for.
- [ ] Camera scanning works on Android Chrome and iOS Safari (manual check noted) with ≤ 300 ms decode on the reference phone.
- [ ] Lighthouse mobile: LCP ≤ 2.0 s, INP ≤ 200 ms; ≤ 200 KB gzipped JS per route (CI check).
- [ ] CSP blocks inline scripts without a nonce (test); no hard-coded user-facing strings (lint).

## Tests
- Component tests (Vitest + Testing Library), Playwright smoke, Lighthouse CI.

## Docs to update
- docs/manuals/customer/01-getting-started.md (create: sign-in, navigation, shortcuts)
- docs/manuals/developer/02-architecture-tour.md (UI section)
