# Gap-cover settlement keeper. Build context: repository root.
# Railway: service cover-keeper, RAILWAY_DOCKERFILE_PATH=packages/cover-client/keeper.Dockerfile
FROM node:22-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/lending/package.json packages/lending/
COPY packages/cover-client/package.json packages/cover-client/
RUN pnpm install --frozen-lockfile --filter @unfreeze/cover-client...
COPY packages/engine packages/engine
COPY packages/lending packages/lending
COPY packages/cover-client packages/cover-client
WORKDIR /app/packages/cover-client
ENV NODE_ENV=production TZ=UTC
EXPOSE 8080
CMD ["node", "--import", "tsx", "scripts/keeper.ts"]
