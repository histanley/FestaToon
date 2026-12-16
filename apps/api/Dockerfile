# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && apk add --no-cache openssl libc6-compat

FROM base AS builder
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/db/package.json packages/db/tsconfig.json packages/db/tsconfig.build.json packages/db/
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/tsconfig.build.json packages/shared/
COPY packages/ai-provider/package.json packages/ai-provider/tsconfig.json packages/ai-provider/tsconfig.build.json packages/ai-provider/
COPY apps/api/package.json apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/

RUN pnpm install --frozen-lockfile --filter @festatoon/api...

COPY packages/db packages/db
COPY packages/shared packages/shared
COPY packages/ai-provider packages/ai-provider
COPY apps/api apps/api

RUN pnpm --filter @festatoon/db prisma:generate
RUN pnpm --filter @festatoon/api... build
RUN pnpm --filter @festatoon/api --prod deploy /app/deployed-api

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV API_PORT=4000
ENV API_HOST=0.0.0.0

RUN addgroup -S festatoon && adduser -S festatoon -G festatoon

COPY --from=builder --chown=festatoon:festatoon /app/deployed-api ./
COPY --from=builder --chown=festatoon:festatoon /app/packages/db/prisma ./prisma

USER festatoon
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:4000/health || exit 1

CMD ["node", "dist/index.js"]
