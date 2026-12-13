#!/bin/sh
# Renders the nginx server config for $DOMAIN (default: localhost) into /tmp/conf.d, then starts nginx.
set -eu
DOMAIN="${DOMAIN:-localhost}"
case "$DOMAIN" in
  *[!A-Za-z0-9.-]*|"") echo "invalid DOMAIN" >&2; exit 1 ;;
esac
mkdir -p /tmp/conf.d
sed "s/__DOMAIN__/$DOMAIN/g" /etc/nginx/default.conf.template > /tmp/conf.d/default.conf
nginx -t
exec nginx -g 'daemon off;'
