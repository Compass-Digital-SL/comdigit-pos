# Adding a module

Modules are the platform's unit of feature configuration (ADR-0017). The registry
lives in `packages/modules` (`src/module-registry.ts`); the licence, settings
hierarchy and the API's `settings` module read from it. This page shows how to
add a module and how licence/settings fit together. **Never fork per customer** —
a customer need becomes a module, a setting, a template or a custom field.

## Define the module

Add a `defineModule({...})` entry to `module-registry.ts`:

```ts
defineModule({
  id: "customer-credit",         // kebab-case, stable
  label: "Customer credit",
  dependsOn: ["customers"],       // enabled-together dependencies
  licensable: true,               // false = always-on spine (never gated)
  permissions: ["credit.manage", "credit.over_limit"], // must be in permissions.ts
  settings: z.object({             // defaults = the platform-level settings
    defaultLimitMinor: z.coerce.number().int().nonnegative().default(0),
    allowOfflineCredit: z.boolean().default(true),
  }),
  posFeatures: ["tender.account"],
  nav: [{ path: "/customers/credit", label: "nav.credit", permission: "credit.payment" }],
  reports: ["debtor-aging"],
})
```

Rules:

- Every permission you list must already exist in `permissions.ts` (the
  route-registry test enumerates this). Add new ones there first.
- Dependencies must be other known modules; cycles are rejected.
- The **settings schema's defaults are the platform defaults** — resolution fills
  any unset key from them, so always give sensible `.default(...)`s.

## Licensing and gating

- A **licensable** module is available only when it is in the installed licence's
  `modules` (ADR-0010) **and** not disabled for the tenant. The route guard
  (`register-routes.ts` → `assertModuleAvailable`) returns `403 module-not-licensed`
  or `403 module-disabled` for a route whose `module` is a gated, unavailable
  module. Always-on modules are never gated.
- Enablement is enforced through the `settings` module routes: `POST
  /modules/:id/enable` (dependencies must be enabled) and `/disable` (no enabled
  dependant may remain).
- Limits (locations/terminals/users) are enforced on create via
  `assertCreateWithinLicence(ctx, resource)` — call it from a module's create
  route before inserting (tenancy already does). Phones count as terminals.

## Settings

Resolve settings with `resolveModuleSettings(moduleId, layers)` (pure, in
`packages/modules`). The API's `settings` service loads the stored
tenant/location/terminal overrides and merges them over the platform defaults,
most specific wins, then validates against the schema. Store an override with
`PUT /settings/:module` (`{ scope, scopeId?, values }`); read the resolved values
with `GET /settings/:module`, and the full picture (modules + permissions +
limits + key settings) with `GET /me/capabilities`.

## Checklist

- [ ] `defineModule` entry added; permissions exist in `permissions.ts`.
- [ ] Settings schema has defaults for every key.
- [ ] Routes declare the correct `module` so the guard gates them.
- [ ] Create routes call `assertCreateWithinLicence` where a limit applies.
- [ ] `pnpm verify` green (the registry/permission tests catch most mistakes).
- [ ] The R1 catalogue in `docs/architecture/modules-and-templates.md` is in sync.
