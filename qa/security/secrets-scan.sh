#!/bin/sh
# Secrets scan: web image bundle, images' filesystem, git history. Local images only.
echo '== web image: file list for suspicious names'
docker run --rm --entrypoint sh havas-web -c 'find /usr/share/nginx/html /etc/nginx -type f | grep -i -E "\.(env|map|pem|key|bak|swp|orig)$|\.git|secret|token" ; echo "[files total: $(find /usr/share/nginx/html -type f | wc -l)]"; ls -la /usr/share/nginx/html; ls /usr/share/nginx/html/data'
echo '== web image: grep bundle for secrets'
docker run --rm --entrypoint sh havas-web -c 'grep -r -a -o -E "[0-9]{8,10}:[A-Za-z0-9_-]{30,}|bot[0-9]{6,}|TELEGRAM[_A-Z]*|api\.telegram\.org|chat_id|-1[0-9]{9,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|BEGIN [A-Z ]*PRIVATE KEY|password|secret|passwd|Authorization|Bearer [A-Za-z0-9._-]+|localhost:[0-9]+|127\.0\.0\.1|C:\\\\Users|d:/myprojects|sourceMappingURL" /usr/share/nginx/html | sort | uniq -c | sort -rn | head -30'
echo '== api image: /app listing and env files'
docker run --rm --entrypoint sh havas-api -c 'id; ls -la /app /app/apps/api; find / -xdev \( -name ".env*" -o -name "*.pem" -o -name "*.map" -o -name ".git" -o -name "*.ts" -path "*/apps/*" \) 2>/dev/null | grep -v node_modules | head; cat /app/.env /app/apps/api/.env 2>&1 | head -3; env | grep -i -E "token|chat|secret|key" || echo "[no secret env vars baked]"'
echo '== image history (ENV/ARG leaks)'
docker history --no-trunc havas-api --format '{{.CreatedBy}}' | grep -i -E 'token|secret|chat|\.env|ARG' || echo '[none in api history]'
docker history --no-trunc havas-web --format '{{.CreatedBy}}' | grep -i -E 'token|secret|chat|\.env|ARG' || echo '[none in web history]'
docker inspect havas-api havas-web --format '{{.Config.Image}} Env={{.Config.Env}}' 2>/dev/null | sed 's/TELEGRAM_BOT_TOKEN=[^ ]*/TELEGRAM_BOT_TOKEN=<redacted>/'
echo '== git history'
cd "$(git rev-parse --show-toplevel)"
git log --all --oneline -- .env '.env.*' ':!.env.example' | head; echo "[env commits above]"
git log --all -p -S'TELEGRAM_BOT_TOKEN=' --oneline | grep -E '^\+TELEGRAM_BOT_TOKEN=.+' | head
git log --all -p | grep -a -o -E '[0-9]{8,10}:[A-Za-z0-9_-]{35}|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}' | head
echo '[git token/key scan done]'
git ls-files | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$' 
echo '== .env.example'; cat .env.example | sed -E 's/(TOKEN=).+/\1<value>/'
echo '== working-tree source grep'
grep -rn -E "[0-9]{8,10}:[A-Za-z0-9_-]{35}" apps deploy e2e qa --include=* -I 2>/dev/null | grep -v node_modules | head -3
