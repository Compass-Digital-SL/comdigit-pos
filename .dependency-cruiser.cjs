/**
 * Module-boundary rules for the monorepo (CLAUDE.md §3, ADR-0002).
 *
 *  - Apps may import packages; packages must never import apps.
 *  - packages/core is pure domain logic: no Node IO builtins.
 *  - API modules talk only through each other's public entrypoint (index.ts),
 *    never another module's internals or tables.
 *  - No circular dependencies.
 *
 * Run: `pnpm run boundaries`.
 */

/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-packages-to-apps",
      comment: "A package must never import an app. Apps depend on packages, not the reverse.",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      name: "core-is-pure",
      comment: "packages/core is pure TypeScript domain logic — no Node IO builtins allowed.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: {
        dependencyTypes: ["core"],
        path: "^(node:)?(fs|fs/promises|net|http|http2|https|dgram|dns|tls|child_process|cluster|worker_threads|inspector|readline|repl|v8|perf_hooks)$",
      },
    },
    {
      name: "no-cross-module-internals",
      comment:
        "API modules must talk through another module's public index.ts, never its internals.",
      severity: "error",
      from: { path: "^apps/api/src/modules/([^/]+)/" },
      to: {
        path: "^apps/api/src/modules/([^/]+)/.+",
        pathNot: ["^apps/api/src/modules/$1/", "^apps/api/src/modules/[^/]+/index\\.ts$"],
      },
    },
    {
      name: "no-circular",
      comment: "Circular dependencies are forbidden.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    // dependency-cruiser's TypeScript-compiler integration does not support the
    // TS 7.0 native-compiler API (it needs <7.0 || >=7.1). We parse with swc
    // instead, which reads TS/TSX syntax independently of the `typescript`
    // version the repo pins. Revisit when dependency-cruiser supports TS 7.0.
    parser: "swc",
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: false,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
    },
    // No `includeOnly`: it would drop core Node builtins (e.g. `fs`) from the
    // graph before the `core-is-pure` rule could flag them. The CLI roots
    // (`apps packages`) scope the crawl; `doNotFollow` stops at node_modules.
    // `/build/` and `/coverage/` cover generated output that is git-ignored but
    // still on disk locally (e.g. the Ladle catalogue build under
    // packages/ui/build) — bundled chunks that are not source and have their own
    // intentional circular imports.
    exclude: {
      path: "(\\.(test|spec)\\.ts$)|(/dist/)|(/build/)|(/coverage/)|(boundaries-fixtures)",
    },
  },
};
