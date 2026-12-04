import { fileURLToPath } from "node:url";
import { cruise, type IConfiguration } from "dependency-cruiser";
import { describe, expect, it } from "vitest";

/**
 * Fixture test proving the boundary-lint mechanism actually reports an error
 * when a forbidden cross-boundary import exists (and stays silent otherwise).
 * The real rules live in `.dependency-cruiser.cjs`; this guards the tooling.
 */

const fixtureDir = fileURLToPath(new URL("../boundaries-fixtures", import.meta.url));

const ruleSet: IConfiguration = {
  forbidden: [
    {
      name: "fixture-no-reach-into-off-limits",
      severity: "error",
      from: { path: "boundaries-fixtures/forbidden-src" },
      to: { path: "boundaries-fixtures/off-limits" },
    },
  ],
};

const options = {
  ruleSet,
  validate: true,
  parser: "swc" as const,
  outputType: "json" as const,
  tsPreCompilationDeps: true,
  doNotFollow: { path: "node_modules" },
  enhancedResolveOptions: {
    extensions: [".ts", ".js"],
    extensionAlias: { ".js": [".ts", ".js"] },
  },
};

async function cruiseErrors(target: string): Promise<number> {
  const result = await Promise.resolve(cruise([target], options));
  const parsed = typeof result.output === "string" ? JSON.parse(result.output) : result.output;
  return parsed.summary.error as number;
}

describe("module boundaries (fixture)", () => {
  it("flags a forbidden cross-boundary import", async () => {
    const errors = await cruiseErrors(`${fixtureDir}/forbidden-src/violation.ts`);
    expect(errors).toBeGreaterThan(0);
  });

  it("passes a file with no forbidden import", async () => {
    const errors = await cruiseErrors(`${fixtureDir}/forbidden-src/clean.ts`);
    expect(errors).toBe(0);
  });
});
