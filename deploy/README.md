# Deploy (Docker Compose)

Services: `web` (nginx, static build, 80/443), `api` (Node, internal only, port 3000 not published), `certs-init` (one-shot self-signed cert), `certbot` (prod only).
Run all commands from the repository root.

## Secrets

Only in `.env` at the repo root (git-ignored; template: `.env.example`): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `DOMAIN`, `LETSENCRYPT_EMAIL`, `TRUST_PROXY`. On the server it lives only on the server. Never baked into images. Certs live in the `certs` volume, order backups in the `orders` volume (`/orders/orders.jsonl`).

## Local (self-signed)

```bash
cp .env.example .env            # optional for web-only; needed for orders
docker compose -f deploy/docker-compose.yml --profile local up -d --build
curl -k -I https://localhost
docker compose -f deploy/docker-compose.yml --profile local down      # add -v to drop volumes
```

Browsers warn about the self-signed cert; accept it for testing.

## Production (Let's Encrypt, webroot)

1. DNS A record for `DOMAIN` points to the server; ports 80/443 open. Set `DOMAIN`, `LETSENCRYPT_EMAIL`, Telegram vars in `.env`.
2. `docker compose -f deploy/docker-compose.yml --profile prod up -d --build` (starts with a temporary self-signed cert so nginx can boot).
3. Remove the placeholder cert, then issue the real one (cert name must stay `havas`; nginx reads `/etc/letsencrypt/live/havas/`):
   ```bash
   docker compose -f deploy/docker-compose.yml --profile prod run --rm --entrypoint sh certbot -c "rm -r /etc/letsencrypt/live/havas"
   docker compose -f deploy/docker-compose.yml --profile prod run --rm --entrypoint certbot certbot \
     certonly --webroot -w /var/www/certbot --cert-name havas -d "$DOMAIN" -m "$LETSENCRYPT_EMAIL" --agree-tos --no-eff-email \
     --deploy-hook "chmod 755 /etc/letsencrypt/live /etc/letsencrypt/archive; chown -R 100:101 /etc/letsencrypt/archive/havas"
   docker compose -f deploy/docker-compose.yml --profile prod exec web nginx -s reload
   ```
   Test first with `--dry-run` (the placeholder must be removed before a non-dry run).

## Renewal

The `certbot` service runs `certbot renew` every 12 h. nginx must reload to pick up a renewed cert: run weekly (cron on host)
`docker compose -f deploy/docker-compose.yml --profile prod exec web nginx -s reload`.

## Notes

- Brotli: `fholzer/nginx-brotli` (pinned tag, brotli compiled into nginx) plus gzip. If the image is replaced by one without brotli, delete the `brotli*` lines in `deploy/nginx/default.conf`.
- CSP: no inline scripts. `style-src` allows `'unsafe-inline'` because `apps/web/index.html` has an inline `<style>`; tighten later by moving it to a CSS file.
- Heavy assets (`.glb .ktx2 .exr .hdr .bin .wasm`) are cached immutable for 1 year: give re-baked files a new name.
- The API sees client IPs via `X-Forwarded-For`, which nginx overwrites with `$remote_addr` (`TRUST_PROXY=true`).
- `.gitattributes` forces LF so shell/nginx files work when checked out on Windows.
