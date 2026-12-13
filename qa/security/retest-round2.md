# Round 2 retest (local stack, commit 3a3cfd3)

| id | round-1 item | status | evidence |
| --- | --- | --- | --- |
| M1 | idempotency store unbounded | FIXED | 25000 distinct keys: journal 15001 lines (cap 10k entries, compaction at 2x), O(1) append, last request 4 ms (r2/) |
| M2 | IPv6 rate key per address | FIXED (unit) | rateLimitKey maps 2001:db8:1:2:aaaa::1 and bbbb::9 to one /64 key; ::ffff:v4 to v4. Live multi-prefix test not possible locally (r2/telegram-split-results.txt) |
| M3 | TLS 1.2 non-PFS ciphers | FIXED | 3 ECDHE-GCM/CHACHA suites accepted (was 25); unknown/no SNI rejected (alert 112); r2/tls-results.txt |
| L1 | Host-header open redirect | FIXED | `Host: evil.example` on :80 gives dropped connection (444); redirect uses `$server_name` |
| L2 | web root + DAC_OVERRIDE; no limits | PARTIAL | DAC_OVERRIDE dropped, mem 256m/512m, pids 128. Master process still root (CapEff 0x4c1) |
| L3 | Telegram 4096 limit | FIXED | 100 long lines: 4 parts <= 4096, tags balanced, all 100 lines kept, no raw `<` |
| L4 | bidi chars | FIXED | `\p{Cf}` stripped (ZWJ/ZWNJ kept) |
| L5 | dotfiles return SPA 200 | FIXED for dotfiles | `/.env`, `/.git/*`, `/.htaccess` give 404. `/package.json`, `/nginx.conf` still return index 200 (harmless, no files exist) |
| L6 | key chmod 644 | FIXED | privkey.pem is -rw------- |
| L7 | .dockerignore | FIXED | `**/.env*` |
| L8 | PII files unbounded | PARTIAL | fallback rotates at 5 MB, volume dir 0700. Rotated `orders-*.jsonl` files have no retention, so still unbounded |
| L9 (api .map files) | PARTIAL/open | `dist/*.js.map` still in api image (info) |

## Regressions

- `entrypoint.sh` DOMAIN templating: no injection. `;`, `/`, `&`, `$`, newline, space, `}`, `*`, backticks, `..` and `_` all rejected with "invalid DOMAIN" before sed. Valid name renders correctly (r2/domain-results.txt). Info: nginx warns about duplicate `wasm` mime type.
- Journal: new low issue. `get()` no longer prunes by TTL (only `set()` does), so an expired key (over 24 h) can still be replayed until the next write. Compaction is not globally serialized: a concurrent append can be lost from the file when a rename lands after it (in-memory map stays correct; only a restart loses it). Both are low.
- Telegram split: no problem; part headers carry the order id.
- No Host / unknown Host / unknown SNI now give 404/444/handshake rejection, so no path to the API without a valid name.

## Unchanged and fine

Fuzz results identical to round 1 (69 cases). Rate-limit bypass attempts (XFF, X-Real-IP, Forwarded, IPv6, X-Client-IP) all stay at 5 then 429. Secrets scan, api user/caps/read-only, no docker.sock: clean.
