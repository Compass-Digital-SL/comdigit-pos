/**
 * Conventional Commits + a mandatory task reference.
 *
 * Every commit subject, body or footer must name a Jira key (e.g. CDPOS-123)
 * or a task id (e.g. T02) so history maps back to the plan. See CLAUDE.md §4.
 */

const TASK_REFERENCE = /(CDPOS-\d+|T\d{2})/;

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
            "commit must reference a Jira key (e.g. CDPOS-123) or a task id (e.g. T02) in the subject or footer",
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
