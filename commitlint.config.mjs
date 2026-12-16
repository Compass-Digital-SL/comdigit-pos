/**
 * Conventional Commits + a mandatory task reference.
 *
 * Every commit subject, body or footer must name a task id (e.g. T02, T11b)
 * so history maps back to the plan. See CLAUDE.md §4 and ADR-0015-A1.
 */

// A standalone task id with an optional `b` suffix; not part of a longer token
// (so `CDPOS-T13`, `ST25` and `T7` don't count).
const TASK_REFERENCE = /(?<![\w-])T\d{2}b?\b/;

/** @type {import("@commitlint/types").UserConfig} */
export default {
  extends: ["@commitlint/config-conventional"],
  plugins: [
    {
      rules: {
        "task-reference-required": (parsed) => {
          const haystack = [parsed.header, parsed.body, parsed.footer].filter(Boolean).join("\n");
          return [
            TASK_REFERENCE.test(haystack),
            "commit must reference a task id (e.g. T02 or T11b) in the subject, body or footer",
          ];
        },
      },
    },
  ],
  rules: {
    "task-reference-required": [2, "always"],
    "header-max-length": [2, "always", 100],
    "scope-enum": [
      2,
      "always",
      [
        "api",
        "admin",
        "pos",
        "mobile",
        "agent",
        "fleet",
        "core",
        "db",
        "ui",
        "printing",
        "infra",
        "docs",
        "ci",
      ],
    ],
  },
};
