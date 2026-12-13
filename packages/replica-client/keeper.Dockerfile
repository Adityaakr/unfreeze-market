# Devnet replica keeper (CoinGecko-priced oracle on the real freeze schedule + liquidator). Build context: repository root.
# Railway: service replica-keeper, RAILWAY_DOCKERFILE_PATH=packages/replica-client/keeper.Dockerfile
FROM node:22-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/coingecko/package.json packages/coingecko/
COPY packages/lending/package.json packages/lending/
COPY packages/cover-client/package.json packages/cover-client/
COPY packages/replica-client/package.json packages/replica-client/
RUN pnpm install --frozen-lockfile --filter @unfreeze/replica-client...
COPY packages/engine packages/engine
COPY packages/coingecko packages/coingecko
COPY packages/lending packages/lending
COPY packages/cover-client packages/cover-client
COPY packages/replica-client packages/replica-client
WORKDIR /app/packages/replica-client
ENV NODE_ENV=production TZ=UTC
EXPOSE 8080
CMD ["node", "--import", "tsx", "scripts/keeper.ts"]
