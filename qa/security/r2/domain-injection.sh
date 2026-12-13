#!/bin/sh
# DOMAIN templating test for deploy/nginx/entrypoint.sh. Output "invalid DOMAIN" = rejected; anything else = accepted
# (nginx -t then fails only because no certs are mounted in this throwaway container).
for d in 'x; include /etc/passwd; #' 'a/b' 'a&b' 'a$b' 'a
b' 'a b' 'x}server{listen 9999' '*.evil.com' '`id`' '../../x' 'good.example.com' 'a_b'; do
  printf '%-30s' "$(printf %s "$d" | tr '\n' '|')"
  docker run --rm -e "DOMAIN=$d" --entrypoint sh havas-web -c 'sh /entrypoint.sh 2>&1 | head -2 | tr "\n" " "; grep -h server_name /tmp/conf.d/default.conf 2>/dev/null | sort -u | tr "\n" " "' ; echo
done
