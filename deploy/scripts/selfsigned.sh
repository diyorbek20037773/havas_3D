#!/bin/sh
# Generates a self-signed cert into the shared certs volume (mounted at /etc/letsencrypt).
# Idempotent: skips if a cert exists. Runs inside an alpine/openssl container; no host tools needed.
set -eu
DIR=/etc/letsencrypt/live/havas
if [ -f "$DIR/fullchain.pem" ] && [ -f "$DIR/privkey.pem" ]; then
  echo "selfsigned: certificate already present, skipping"
  exit 0
fi
CN="${DOMAIN:-localhost}"
mkdir -p "$DIR"
openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -keyout "$DIR/privkey.pem" -out "$DIR/fullchain.pem" \
  -subj "/CN=$CN" \
  -addext "subjectAltName=DNS:$CN,DNS:localhost,IP:127.0.0.1"
chmod 644 "$DIR/fullchain.pem"
chmod 600 "$DIR/privkey.pem"
# nginx runs unprivileged (uid 100 / gid 101 in the nginx image) and must read the key
chown 100:101 "$DIR/privkey.pem"
echo "selfsigned: created for $CN"
