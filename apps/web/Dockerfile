# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && apk add --no-cache libc6-compat

FROM base AS builder
WORKDIR /app
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_OUTPUT_STANDALONE=true

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/tsconfig.json packages/shared/tsconfig.build.json packages/shared/
COPY packages/ai-provider/package.json packages/ai-provider/tsconfig.json packages/ai-provider/tsconfig.build.json packages/ai-provider/
COPY apps/web/package.json apps/web/tsconfig.json apps/web/next.config.ts apps/web/

RUN pnpm install --frozen-lockfile --filter @festatoon/web...

COPY packages/shared packages/shared
COPY packages/ai-provider packages/ai-provider
COPY apps/web apps/web

RUN pnpm --filter @festatoon/shared build && pnpm --filter @festatoon/ai-provider build
RUN pnpm --filter @festatoon/web build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup -S festatoon && adduser -S festatoon -G festatoon

COPY --from=builder --chown=festatoon:festatoon /app/apps/web/.next/standalone ./
COPY --from=builder --chown=festatoon:festatoon /app/apps/web/.next/static ./apps/web/.next/static

USER festatoon
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/ || exit 1

CMD ["node", "apps/web/server.js"]
