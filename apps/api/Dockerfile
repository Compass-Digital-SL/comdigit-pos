# syntax=docker/dockerfile:1

# COMDIGIT POS API image (ADR-0016: containers run as non-root, read-only rootfs
# where possible; Trivy must show no high/critical). Multi-stage:
#   1. base    — pnpm via corepack, pinned Node 26.
#   2. deps    — install the full monorepo with a frozen lockfile.
#   3. build   — build @comdigit/api (and its workspace deps).
#   4. prod    — install production deps only.
#   5. runtime — a slim, non-root image carrying just dist + prod node_modules.

ARG NODE_VERSION=26-bookworm-slim

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/api/package.json ./apps/api/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter @comdigit/api build

FROM base AS prod
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/api/package.json ./apps/api/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod

FROM node:${NODE_VERSION} AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    ROLE=api
WORKDIR /app

# Copy the production dependency tree and the built output. Ownership is set to
# the image's built-in unprivileged `node` user.
COPY --from=prod --chown=node:node /repo/node_modules ./node_modules
COPY --from=prod --chown=node:node /repo/packages ./packages
COPY --from=build --chown=node:node /repo/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /repo/apps/api/package.json ./apps/api/package.json

# Non-root. The container is designed to run with `--read-only` plus a tmpfs for
# /tmp; nothing is written to the image filesystem at runtime.
USER node
EXPOSE 3000

# A plain node healthcheck (no curl in the slim image, keeping the attack
# surface small). Hits the liveness endpoint.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
