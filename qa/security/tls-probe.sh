#!/bin/sh
# TLS probe of the local nginx via an openssl container on the compose network.
N=havas_default
O="docker run --rm --network $N --entrypoint openssl alpine/openssl:3.5.4"
for v in ssl3 tls1 tls1_1 tls1_2 tls1_3; do
  printf '%-8s' $v
  echo | $O s_client -connect web:443 -servername localhost -$v 2>&1 | grep -E 'Protocol *:|Cipher *:|no protocol|alert|unsupported|Cipher is' | head -2 | tr '\n' ' '; echo
done
echo '--- TLS1.2 cipher enumeration'
for c in $($O ciphers -s -tls1_2 'ALL:COMPLEMENTOFALL' | tr ':' ' '); do
  r=$(echo | $O s_client -connect web:443 -servername localhost -tls1_2 -cipher "$c" 2>&1 | grep -c 'Cipher is '"$c")
  [ "$r" -gt 0 ] && echo "accepted: $c"
done
echo '--- cert'
echo | $O s_client -connect web:443 -servername localhost 2>/dev/null | $O x509 -noout -subject -issuer -dates -ext subjectAltName 2>&1 | head
echo | $O s_client -connect web:443 -servername localhost -showcerts 2>/dev/null | grep -E 'Server public key|Signature type|Verification' 
echo '--- session tickets / OCSP'
echo | $O s_client -connect web:443 -servername localhost -status 2>&1 | grep -E 'OCSP|Session-ID-ctx|TLS session ticket' | head
