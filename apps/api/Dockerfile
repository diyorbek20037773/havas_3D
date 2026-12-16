# Build context: repository root (see deploy/docker-compose.yml)
FROM node:22-alpine AS build
WORKDIR /repo
ENV NPM_CONFIG_FETCH_RETRIES=6 NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=2000 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_AUDIT=false
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci -w @havas/api --include-workspace-root
COPY apps/api apps/api
RUN npm run build -w @havas/api && find apps/api/dist -name '*.map' -delete

FROM node:22-alpine AS deps
WORKDIR /repo
ENV NPM_CONFIG_FETCH_RETRIES=6 NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=2000 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_AUDIT=false
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci -w @havas/api --include-workspace-root=false --omit=dev && find node_modules -name '*.map' -delete && npm cache clean --force

FROM node:22-alpine AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 \
    CATALOG_PATH=/app/data/catalog.json ORDERS_FALLBACK_PATH=/orders/orders.jsonl
WORKDIR /app/apps/api
COPY --from=deps /repo/node_modules /app/node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY apps/api/package.json ./package.json
RUN mkdir -p /orders /app/data && chown node:node /orders && chmod 700 /orders
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
