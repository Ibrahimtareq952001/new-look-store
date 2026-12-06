# Build context is the repo root: docker compose build worker (context: .)
# The worker imports @newlook/db and @newlook/core as .ts source, so it runs with tsx.
FROM node:22-slim
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY patches patches
COPY apps/worker/package.json apps/worker/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile --filter @newlook/worker...
COPY packages/core packages/core
COPY packages/db packages/db
COPY apps/worker apps/worker
# style.ts reads the brand's background colour from brand/tokens.json (its only file).
COPY brand/tokens.json brand/
WORKDIR /repo/apps/worker
CMD ["pnpm", "start"]
