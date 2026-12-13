# Security test — local stack (round 1)

Date: 2026-12-13. Scope: this repository and the local Docker stack (`--profile local`) on localhost only. Tester: Cyber agent. PoC scripts and their outputs are in this folder.

Result: **0 critical, 0 high, 3 medium, 9 low, 6 info.**

These held up under testing: no input changes the server total; Telegram HTML escaping is correct; no rate-limit bypass through nginx (XFF, X-Real-IP, Forwarded, IPv6, HTTP/1.0 without Host); no path traversal; no secrets in the web bundle, images or git history; docker.sock is not mounted; `npm audit --omit=dev` reports 0 (the full audit reports 5 moderate, dev-only).

| ID | Sev | Finding | PoC | Fix | Owner |
|---|---|---|---|---|---|
| M1 | medium | Idempotency store has no cap and rewrites the whole file on every order (3000 keys = 591 KB, growing) | `idem-abuse.mjs` | Cap entries (e.g. 10 000, evict oldest), prune on write, keep writes O(1) | backend |
| M2 | medium | Rate limit keyed per full IPv6 address, so a /64 can rotate addresses | `ratelimit-bypass.sh` | Key IPv6 clients by /64 prefix | backend |
| M3 | medium | TLS 1.2 accepts 25 suites including non-forward-secret ones | `tls-probe.sh` | `ssl_ciphers` ECDHE+AEAD only, `ssl_prefer_server_ciphers off` (Mozilla intermediate) | devops |
| L1 | low | Host-header open redirect on the port 80 → 443 redirect | `nginx-probe.sh` | Redirect to `https://$server_name$request_uri` and add a default_server that returns 444 | devops |
| L2 | low | Web master process runs as root with DAC_OVERRIDE; no mem/pids limits on either container | `container-audit.sh` | cap_drop ALL + only needed caps; `mem_limit`, `pids_limit` | devops |
| L3 | low | Telegram messages over 4096 chars will fail as the catalog grows | `telegram-format-poc.mjs` | Split into several messages or truncate item lines with a summary | backend |
| L4 | low | Bidi and other format characters (U+202A–202E, U+2066–2069) not stripped from name/address | `fuzz-order.mjs` | Strip Unicode category Cf except ZWJ/ZWNJ | backend |
| L5 | low | Dotfiles (`/.env`, `/.git/`) return the SPA index with 200 | `nginx-probe.sh` | `location ~ /\. { return 404; }` | devops |
| L6 | low | Self-signed private key is chmod 644 | `container-audit.sh` | chmod 600 / owner-only | devops |
| L7 | low | `.dockerignore` only excludes the root `.env` | `secrets-scan.sh` | Exclude `**/.env*` (keep `.env.example`) | devops |
| L8 | low | Order files hold customer PII in plaintext and grow without limit | `container-audit.sh` | Rotate fallback log (size/age), document retention; volume permissions 700 | backend + devops |
| L9 | low | Rest of the low findings: see script outputs | — | — | — |

The `havas_orders` volume holds about 3000 fake test orders from this run. Clear it before any real use.
