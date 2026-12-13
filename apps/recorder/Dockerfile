# Build context: repository root. Railway: RAILWAY_DOCKERFILE_PATH=apps/recorder/Dockerfile
FROM node:22-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages/coingecko/package.json packages/coingecko/
COPY packages/engine/package.json packages/engine/
COPY packages/lending/package.json packages/lending/
COPY apps/recorder/package.json apps/recorder/
RUN pnpm install --frozen-lockfile --filter @unfreeze/recorder...
COPY packages/coingecko packages/coingecko
COPY packages/engine packages/engine
COPY packages/lending packages/lending
COPY apps/recorder apps/recorder
WORKDIR /app/apps/recorder
ENV NODE_ENV=production TZ=UTC
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/index.ts"]
