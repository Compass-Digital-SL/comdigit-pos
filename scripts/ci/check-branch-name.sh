#!/usr/bin/env bash
# Enforce the branch convention (ADR-0015, CLAUDE.md §4):
#   (feature|fix|chore)/<task-ref>-<slug>
# <task-ref> is a Jira key `CDPOS-<n>`, or the interim placeholder used while
# Jira is TBD: a bare task id `T<nn>` or the repo-wide `CDPOS-T<nn>` form (the
# same task reference commitlint accepts — see commitlint.config.mjs).
#
# Usage: check-branch-name.sh <branch-name>
set -euo pipefail

branch="${1:-}"
if [ -z "$branch" ]; then
  echo "::error::No branch name supplied to check-branch-name.sh" >&2
  exit 2
fi

pattern='^(feature|fix|chore)/(CDPOS-([0-9]+|T[0-9]{2})|T[0-9]{2})-[a-z0-9]+(-[a-z0-9]+)*$'

if printf '%s' "$branch" | grep -qE "$pattern"; then
  echo "Branch '$branch' matches the convention."
  exit 0
fi

cat >&2 <<EOF
::error::Branch '$branch' does not match the required convention.
Expected: (feature|fix|chore)/<task-ref>-<kebab-slug>
  e.g. feature/CDPOS-123-catalog-routes
       chore/CDPOS-T03-ci-pipeline
       fix/T09-override-token-ttl
EOF
exit 1
