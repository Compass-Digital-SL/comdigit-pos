# syntax=docker/dockerfile:1

# COMDIGIT POS instance-agent image (ADR-0004, ADR-0016: non-root).
# Mirrors the API image's multi-stage shape. The agent needs the docker CLI to
# manage customer stacks on the cell, mounted via the host's docker socket.

ARG NODE_VERSION=26-bookworm-slim
ARG PNPM_VERSION=11.5.0
ARG DOCKER_CLI_VERSION=29.10.2-cli

# Source of the docker CLI + compose v2 plugin copied into the runtime stage.
FROM docker:${DOCKER_CLI_VERSION} AS docker-cli

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    npm_config_verify_deps_before_run=false
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/agent/package.json ./apps/agent/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

FROM deps AS build
COPY . .
# The agent's sources import @comdigit/contracts, which resolves through its
# package.json `main` (`./dist/index.js`), so it must be built first.
RUN node_modules/.bin/tsc -p packages/contracts/tsconfig.json \
    && node_modules/.bin/tsc -p apps/agent/tsconfig.json

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production
WORKDIR /app

# docker CLI + compose plugin so the agent can drive customer stacks on the cell.
# Copied from the official image: Debian bookworm has no compose v2 package, and
# `docker.io` would also install the unused daemon.
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates zstd postgresql-client \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/agent/node_modules ./apps/agent/node_modules
COPY --from=build --chown=node:node /repo/apps/agent/dist ./apps/agent/dist
COPY --from=build --chown=node:node /repo/apps/agent/package.json ./apps/agent/package.json

# The agent runs as a member of the docker group (added on the cell) so it can
# reach the mounted socket; it is never root.
USER node

ENTRYPOINT ["node", "apps/agent/dist/cli.js"]
CMD ["update"]
