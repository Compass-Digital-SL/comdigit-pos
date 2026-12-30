#!/usr/bin/env bash
# Enforce the branch convention (ADR-0015, CLAUDE.md §4):
#   (feature|fix|chore)/<task-ref>-<slug>
# <task-ref> is the task id `T<nn>` with an optional `b` suffix (e.g. T13, T11b):
# the same task reference commitlint accepts (commitlint.config.mjs, ADR-0015-A1).
#
# Usage: check-branch-name.sh <branch-name>
set -euo pipefail

branch="${1:-}"
if [ -z "$branch" ]; then
  echo "::error::No branch name supplied to check-branch-name.sh" >&2
  exit 2
fi

# Tool-managed branches are exempt: their names are fixed by the automation that
# creates them (release-please's `release-please--branches--*`, Dependabot's
# `dependabot/*`), not by a developer, so the task-id convention cannot apply.
# Without this, every generated PR (e.g. the release PR) fails branch-name forever.
case "$branch" in
  release-please--* | dependabot/*)
    echo "Branch '$branch' is a tool-managed branch; convention check skipped."
    exit 0
    ;;
esac

pattern='^(feature|fix|chore)/T[0-9]{2}b?-[a-z0-9]+(-[a-z0-9]+)*$'

if printf '%s' "$branch" | grep -qE "$pattern"; then
  echo "Branch '$branch' matches the convention."
  exit 0
fi

cat >&2 <<EOF
::error::Branch '$branch' does not match the required convention.
Expected: (feature|fix|chore)/T<nn>-<kebab-slug>
  e.g. feature/T13-catalog-routes
       chore/T11b-progress-cleanup
       fix/T09-override-token-ttl
EOF
exit 1
