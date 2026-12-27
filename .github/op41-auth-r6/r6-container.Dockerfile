# syntax=docker/dockerfile:1
FROM --platform=linux/amd64 public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb AS dependencies

WORKDIR /workspace/backend
RUN apk add --no-cache python3 make g++ libc6-compat
COPY backend/package.json backend/package-lock.json ./
# Build-only network access is needed for the locked npm tarballs. Optional
# platform packages are omitted; the focused Auth harness does not import them.
RUN npm ci --include=dev --omit=optional --no-audit --no-fund

FROM --platform=linux/amd64 public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb AS runtime
ARG OP41_SOURCE_SHA
ARG OP41_LOCK_SHA256
LABEL org.opencontainers.image.title="OP41 Auth r6 isolated runner" \
      org.opencontainers.image.revision="${OP41_SOURCE_SHA}" \
      org.opencontainers.image.vendor="PubSystem synthetic laboratory" \
      io.pubsystem.op41.lock-sha256="${OP41_LOCK_SHA256}" \
      io.pubsystem.op41.node-base="public.ecr.aws/docker/library/node@sha256:afdf98210b07b586eb71fa22ba2e432e058e4cd1304d31ed60888755b8c865fb"

WORKDIR /workspace/backend
RUN apk add --no-cache libstdc++ libc6-compat
COPY --from=dependencies --chown=node:node /workspace/backend/node_modules ./node_modules
COPY --chown=node:node backend/package.json ./package.json
COPY --chown=node:node backend/tsconfig.json ./tsconfig.json
COPY --chown=node:node backend/tsconfig.build.json ./tsconfig.build.json
COPY --chown=node:node backend/src ./src
COPY --chown=node:node backend/test/jest-e2e.json ./test/jest-e2e.json
COPY --chown=node:node backend/test/auth-socket-session.synthetic.e2e-spec.ts ./test/auth-socket-session.synthetic.e2e-spec.ts
COPY --chown=node:node backend/test/helpers/assert-safe-test-database.ts ./test/helpers/assert-safe-test-database.ts
COPY --chown=node:node r6-container-runner.mjs /opt/op41/r6-container-runner.mjs
COPY --chown=node:node r6-container-redis-relay.mjs /opt/op41/r6-container-redis-relay.mjs
COPY --chown=node:node r6-redis-relay.mjs /opt/op41/r6-redis-relay.mjs
COPY --chown=node:node r6-container-egress-guard.cjs /opt/op41/r6-container-egress-guard.cjs

ENV NODE_ENV=test
USER node
ENTRYPOINT ["node", "/opt/op41/r6-container-runner.mjs"]

