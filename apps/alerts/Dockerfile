# Build context: repository root. Railway: RAILWAY_DOCKERFILE_PATH=apps/alerts/Dockerfile
FROM node:22-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.2 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/alerts/package.json apps/alerts/
RUN pnpm install --frozen-lockfile --filter @unfreeze/alerts...
COPY apps/alerts apps/alerts
WORKDIR /app/apps/alerts
ENV NODE_ENV=production TZ=UTC
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/index.ts"]
