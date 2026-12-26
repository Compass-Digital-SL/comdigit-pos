# syntax=docker/dockerfile:1

# COMDIGIT POS API image (ADR-0016: containers run as non-root, read-only rootfs
# where possible; Trivy must show no high/critical). Multi-stage:
#   1. base    — pnpm via corepack, pinned Node 26.
#   2. deps    — install the full monorepo with a frozen lockfile.
#   3. build   — build @comdigit/api (and its workspace deps).
#   4. prod    — install production deps only.
#   5. runtime — a slim, non-root image carrying just dist + prod node_modules.

ARG NODE_VERSION=26-bookworm-slim
# Keep in step with package.json `packageManager`.
ARG PNPM_VERSION=11.5.0

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    # No git in the image; skip pnpm's pre-run node_modules verification.
    npm_config_verify_deps_before_run=false
# Node 26 no longer bundles corepack, so install the pinned pnpm with npm.
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/api/package.json ./apps/api/package.json
# --ignore-scripts: skip the root `prepare` (lefthook, needs git) and dependency
# build scripts — none are needed to build or run the API in the image.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

FROM deps AS build
COPY . .
# Build the API's workspace dependencies first, then the API, with tsc directly
# (bypassing pnpm/turbo, which run a git-backed deps check the image lacks).
# Workspace packages resolve through their package.json `main` (`./dist/index.js`),
# so the order matters: contracts -> modules -> db, then core and i18n, then the
# API. Add any new @comdigit/* dependency of the API here, before its consumers.
RUN node_modules/.bin/tsc -p packages/contracts/tsconfig.json \
    && node_modules/.bin/tsc -p packages/modules/tsconfig.json \
    && node_modules/.bin/tsc -p packages/db/tsconfig.json \
    && node_modules/.bin/tsc -p packages/core/tsconfig.json \
    && node_modules/.bin/tsc -p packages/i18n/tsconfig.json \
    && node_modules/.bin/tsc -p apps/api/tsconfig.json

# Replace the full install with production dependencies only, so dev tooling
# (typescript, esbuild, lefthook, ...) never reaches the runtime image.
FROM build AS prod
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    rm -rf node_modules packages/*/node_modules apps/*/node_modules \
    && pnpm install --prod --frozen-lockfile --ignore-scripts --filter "@comdigit/api..." \
    && node scripts/docker/prune-optional-peers.mjs apps/api

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    ROLE=api
WORKDIR /app

# The runtime only needs `node`: drop the bundled package managers (and their CVEs).
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

# Copy the production dependency tree, the built workspace packages (with their
# dist/) and the API's build output from the `prod` stage, preserving the
# `/repo`→`/app` relative layout so pnpm's relative node_modules symlinks still
# resolve. Ownership is the image's built-in unprivileged `node` user.
COPY --from=prod --chown=node:node /repo/node_modules ./node_modules
COPY --from=prod --chown=node:node /repo/packages ./packages
COPY --from=prod --chown=node:node /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod --chown=node:node /repo/apps/api/dist ./apps/api/dist
COPY --from=prod --chown=node:node /repo/apps/api/package.json ./apps/api/package.json

# Non-root. The container is designed to run with `--read-only` plus a tmpfs for
# /tmp; nothing is written to the image filesystem at runtime.
USER node
EXPOSE 3000

# A plain node healthcheck (no curl in the slim image, keeping the attack
# surface small). Hits the liveness endpoint.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
