#!/bin/sh
# nginx probes against the LOCAL stack only.
B=https://localhost
c() { printf '%-46s' "$1"; shift; curl -sk -o /tmp/nb.$$ -D /tmp/nh.$$ -w '%{http_code} %{size_download}B ' "$@"; head -c 60 /tmp/nb.$$ | tr '\n\r' '  '; echo; }
for p in /.env /.git/config /.git/HEAD /.gitignore /.htaccess /package.json /nginx.conf /etc/passwd /assets/ /assets /data/ /products/ ; do c "GET $p" $B$p; done
c "traversal /../../etc/passwd (as-is)" --path-as-is $B/../../etc/passwd
c "traversal /assets/../../etc/passwd" --path-as-is $B/assets/../../etc/passwd
c "traversal %2e%2e" --path-as-is "$B/assets/%2e%2e/%2e%2e/etc/passwd"
c "traversal %2f" --path-as-is "$B/..%2f..%2fetc/passwd"
c "traversal /assets%00" --path-as-is "$B/assets%00/x"
c "double-encoded" --path-as-is "$B/%252e%252e/etc/passwd"
c "backslash" --path-as-is "$B/..\\..\\etc\\passwd"
c "api traversal /api/../.env" --path-as-is $B/api/../.env
c "api /api/%2e%2e/health" --path-as-is $B/api/%2e%2e/health
c "api unknown route" $B/api/nope
c "api GET /api/order" $B/api/order
c "api path with bad chars" "$B/api/%ff%fe"
for m in TRACE PUT DELETE OPTIONS PATCH CONNECT; do c "$m /" -X $m $B/; done
c "TRACE /api/order" -X TRACE $B/api/order
c "OPTIONS /api/order (CORS preflight)" -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST' $B/api/order
echo '--- CORS headers on POST with Origin evil'; curl -sk -D - -o /dev/null -X POST -H 'Origin: https://evil.example' -H 'content-type: application/json' -d '{}' $B/api/health | grep -i -E 'access-control|vary|HTTP/'
echo '--- GET /api/health with Origin:'; curl -sk -D - -o /dev/null -H 'Origin: https://evil.example' $B/api/health | grep -i -E 'access-control|HTTP/'
echo '--- headers /'; curl -sk -I $B/ | sed -n '1,20p'
echo '--- headers /assets file'; f=$(curl -sk $B/ | grep -o '/assets/[^"]*\.js' | head -1); echo $f; curl -sk -I $B$f | grep -i -E 'HTTP|cache|content-type|encoding|content-sec|x-content'
echo '--- 404 page / SPA fallback'; curl -sk -D - -o /dev/null $B/nonexistent.php | head -3
echo '--- 404 static in /assets'; curl -sk -i $B/assets/none.js | head -12
echo '--- HTTP redirect'; curl -s -D - -o /dev/null http://localhost/a?b=1 | head -4
echo '--- host injection redirect'; curl -s -D - -o /dev/null -H 'Host: evil.example' http://localhost/ | grep -i location
echo '--- host header weird https'; curl -sk -D - -o /dev/null -H 'Host: evil.example' $B/ | head -1
echo '--- server banner'; curl -sk -I $B/ | grep -i -E '^server|x-powered'
echo '--- Range / big header'; curl -sk -o /dev/null -w '%{http_code}\n' -H "X-A: $(head -c 20000 /dev/zero | tr '\0' a)" $B/
echo '--- large body non-api'; head -c 2000000 /dev/zero | curl -sk -o /dev/null -w '%{http_code}\n' -X POST --data-binary @- $B/
echo '--- large body api (nginx 32k)'; head -c 100000 /dev/zero | tr '\0' a | curl -sk -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' --data-binary @- $B/api/order
rm -f /tmp/nb.$$ /tmp/nh.$$
