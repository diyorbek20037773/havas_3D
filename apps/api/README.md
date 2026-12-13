# @havas/api

Fastify order API. See CLAUDE.md section 13.

## Data files (`apps/api/data/`, or next to `ORDERS_FALLBACK_PATH`)

- `orders-fallback.jsonl`: orders Telegram could not deliver. Contains customer
  name, phone and address in plaintext (PII). Rotated at 5 MB to
  `orders-YYYYMMDD-HHMM.jsonl`; rotated files are never deleted automatically.
- `idempotency.jsonl`: idempotency keys (max 10 000 entries, 24 h). Holds no PII.
- `order-counter.txt`: last order number.

## PII retention

TODO(havas): decide the retention period for fallback order files (and who may
read them). Until then: keep the volume owner-only (mode 700), delete rotated
files manually once the operator has processed them, and never copy them off
the server.
