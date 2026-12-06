/*
 * Lighthouse CI for the admin shell (performance-budgets.md: mobile LCP ≤ 2.0 s,
 * INP ≤ 200 ms). Run in CI against a built, running app (see
 * .github/workflows/web-perf.yml). The sign-in route is public and needs no
 * backend session, so it is the stable target for the lab run.
 */
module.exports = {
  ci: {
    collect: {
      startServerCommand: "pnpm exec next start -p 3100",
      startServerReadyPattern: "Ready",
      url: ["http://localhost:3100/signin"],
      numberOfRuns: 3,
      settings: { onlyCategories: ["performance", "accessibility"] },
    },
    assert: {
      assertions: {
        "categories:performance": ["error", { minScore: 0.9 }],
        "categories:accessibility": ["error", { minScore: 0.9 }],
        "largest-contentful-paint": ["error", { maxNumericValue: 2000 }],
        // INP is a field metric; total-blocking-time is its lab proxy.
        "total-blocking-time": ["error", { maxNumericValue: 200 }],
      },
    },
    upload: { target: "temporary-public-storage" },
  },
};
