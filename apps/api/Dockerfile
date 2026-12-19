# Build context: repository root (needs prisma/ and docs/api/openapi.yaml)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @propertysphere/api --include-workspace-root
COPY prisma ./prisma
RUN npx prisma generate --schema prisma/schema.prisma
COPY apps/api apps/api
RUN npm -w apps/api run build && npm prune --omit=dev --workspace @propertysphere/api --include-workspace-root

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY prisma ./prisma
COPY docs/api/openapi.yaml ./docs/api/openapi.yaml
RUN npm i -g prisma@6.19.3 --no-audit --no-fund && addgroup -S app && adduser -S app -G app
USER app
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:${PORT:-4000}/health || exit 1
# Apply pending migrations, then start (node receives SIGTERM directly for graceful shutdown).
CMD ["sh", "-c", "prisma migrate deploy --schema /app/prisma/schema.prisma && exec node dist/server.js"]
