# Build context: repository root (see deploy/docker-compose.yml)
FROM node:22-alpine AS build
WORKDIR /repo
ENV NPM_CONFIG_FETCH_RETRIES=6 NPM_CONFIG_FETCH_RETRY_MINTIMEOUT=2000 NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_AUDIT=false
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
RUN npm ci -w @havas/web --include-workspace-root
COPY apps/web apps/web
RUN npm run build -w @havas/web

FROM fholzer/nginx-brotli:v1.28.0 AS runtime
COPY deploy/nginx/nginx.conf /etc/nginx/nginx.conf
COPY deploy/nginx/default.conf /etc/nginx/default.conf.template
COPY deploy/nginx/entrypoint.sh /entrypoint.sh
COPY deploy/nginx/security.conf /etc/nginx/snippets/security.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080 8443
ENTRYPOINT ["/bin/sh", "/entrypoint.sh"]
