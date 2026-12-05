import { checkRoutes, formatProblems } from "./registry/check.js";
import { allRoutes } from "./routes.js";

/**
 * `pnpm --filter api routes:check` entrypoint. Fails (exit 1) when any route is
 * missing its module, permission, rateClass or request/response schema. CI runs
 * this after the build (T03); the same logic is also exercised by check.test.ts.
 */
const problems = checkRoutes(allRoutes);
if (problems.length > 0) {
  console.error(
    `routes:check FAILED — ${problems.length} problem(s):\n${formatProblems(problems)}`,
  );
  process.exit(1);
}
console.info(`routes:check OK — ${allRoutes.length} route(s) validated.`);
