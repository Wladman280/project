#!/usr/bin/env bash
# Исправление: в журнале и в лимите запросов должны быть настоящие адреса
# посетителей, а не 127.0.0.1. Запуск:
#   curl -s https://wladman280.github.io/project/r | bash
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Нужен root"; exit 1; }
F=/etc/nginx/stream-turn.conf
[ -f "$F" ] || { echo "Сначала команда k"; exit 1; }
BK=/root/backup-r-$(date +%s); mkdir -p $BK
cp -a "$F" /etc/nginx/nginx.conf $BK/
rollback() {
  echo "ОШИБКА — возвращаю как было"
  cp -a $BK/stream-turn.conf "$F"
  systemctl restart nginx
  exit 1
}
cat > "$F" <<'STREAM'
stream {
    map $ssl_preread_server_name $backend {
        turn.de29.ru 127.0.0.1:8445;
        default      127.0.0.1:8443;
    }
    server {
        listen 443;
        listen [::]:443 ipv6only=on;
        ssl_preread on;
        proxy_pass $backend;
        proxy_protocol on;
    }
    server {
        listen 127.0.0.1:8445 proxy_protocol;
        proxy_pass 127.0.0.1:5349;
    }
}
STREAM
nginx -t || rollback
systemctl restart nginx || rollback
sleep 2
echo
echo "=== Проверка ==="
H=$(curl -s https://de29.ru/healthz); echo "Прокси (ожидается ok): $H"
[ "$H" = "ok" ] || rollback
echo -n "Адрес в журнале (должен быть НЕ 127.0.0.1): "
tail -n 1 /var/log/nginx/access.log | cut -d' ' -f1
echo | openssl s_client -connect 127.0.0.1:443 -servername turn.de29.ru 2>/dev/null | grep -q 'Verify return code: 0' && echo "TURN по 443: OK" || echo "TURN по 443: проверьте"
echo "ГОТОВО"
