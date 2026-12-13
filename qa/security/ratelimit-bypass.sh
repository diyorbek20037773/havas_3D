#!/bin/sh
# Rate-limit bypass attempts through nginx (localhost only). Limit = 5 req/min/IP.
# usage: sh ratelimit-bypass.sh   (waits 65 s between phases so the window resets)
U=https://localhost/api/order
hit() { curl -sk -o /dev/null -w '%{http_code} ' -X POST -H 'content-type: application/json' -d '{}' "$@" $U; }
run() { label=$1; shift; printf '%-34s' "$label"; for i in 1 2 3 4 5 6 7 8; do hit "$@"; done; echo; sleep 65; }
run "baseline"
run "XFF rotating (1.2.3.\$i)" -H 'X-Forwarded-For: 1.2.3.4'
run "XFF IPv6 ::1" -H 'X-Forwarded-For: ::1'
run "X-Real-IP spoof" -H 'X-Real-IP: 9.9.9.9'
run "Forwarded: for=" -H 'Forwarded: for=8.8.8.8'
run "XFF + ::ffff mapped" -H 'X-Forwarded-For: ::ffff:7.7.7.7, 6.6.6.6'
run "X-Client-IP / True-Client-IP" -H 'X-Client-IP: 5.5.5.5' -H 'True-Client-IP: 4.4.4.4' -H 'CF-Connecting-IP: 3.3.3.3'
printf '%-34s' "HTTP/1.0 no Host"; for i in 1 2 3 4 5 6 7 8; do printf 'POST /api/order HTTP/1.0\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}' | openssl s_client -quiet -connect localhost:443 2>/dev/null | head -1 | cut -d' ' -f2 | tr '\n' ' '; done; echo
