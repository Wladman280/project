#!/usr/bin/env bash
# Звонки через порт 443 (TURN поверх TLS) для мобильного интернета.
# Нужна запись DNS: turn.de29.ru -> IP сервера.
# Запуск:  curl -s https://wladman280.github.io/project/k | bash
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Нужен root"; exit 1; }
CONF=/etc/nginx/sites-available/supabase-proxy
NAME=turn.de29.ru
[ -f "$CONF" ] || { echo "Сначала поставьте прокси"; exit 1; }
command -v turnserver >/dev/null || { echo "Сначала поставьте TURN (команда t)"; exit 1; }

IP="$(curl -4 -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')"
DNS="$(getent ahostsv4 "$NAME" | awk '{print $1; exit}')"
if [ "$DNS" != "$IP" ]; then
  echo "СТОП: $NAME указывает на '${DNS:-ничего}', а нужно на $IP."
  echo "Добавьте A-запись turn.de29.ru -> $IP в панели Sprintbox, подождите 5-10 минут и повторите."
  exit 1
fi

BK=/root/backup-k-$(date +%s); mkdir -p $BK
cp -a "$CONF" /etc/nginx/nginx.conf $BK/
rollback() {
  echo "ОШИБКА — возвращаю как было"
  cp -a $BK/supabase-proxy "$CONF"; cp -a $BK/nginx.conf /etc/nginx/nginx.conf
  rm -f /etc/nginx/stream-turn.conf
  systemctl restart nginx; systemctl restart coturn
  echo "Откат сделан, сайт и прокси работают по-старому."
  exit 1
}

export DEBIAN_FRONTEND=noninteractive
apt-get -o DPkg::Lock::Timeout=600 install -y libnginx-mod-stream openssl >/dev/null || rollback

# 1. Сертификат на turn.de29.ru (добавляем имя к существующему)
if ! grep -q "$NAME" "$CONF"; then
  sed -i "0,/server_name /s/server_name \(.*\);/server_name \1 $NAME;/" "$CONF"
fi
nginx -t || rollback
systemctl reload nginx
NAMES=$(grep -m1 'server_name' "$CONF" | sed 's/server_name//; s/;//')
ARGS=(); for n in $NAMES; do ARGS+=(-d "$n"); done
certbot --nginx "${ARGS[@]}" --non-interactive --agree-tos --expand \
  --register-unsafely-without-email || rollback

LIVE=""
for d in /etc/letsencrypt/live/*/; do
  if openssl x509 -in "$d/fullchain.pem" -noout -text 2>/dev/null | grep -q "DNS:$NAME"; then LIVE="$d"; break; fi
done
[ -n "$LIVE" ] || { echo "Сертификат для $NAME не найден"; rollback; }

# 2. Копия сертификата для coturn + обновление при продлении
mkdir -p /etc/coturn/certs
cat > /etc/letsencrypt/renewal-hooks/deploy/coturn.sh <<HOOK
#!/bin/sh
cp -L ${LIVE}fullchain.pem /etc/coturn/certs/fullchain.pem
cp -L ${LIVE}privkey.pem /etc/coturn/certs/privkey.pem
chown turnserver:turnserver /etc/coturn/certs/*.pem 2>/dev/null || chmod 644 /etc/coturn/certs/*.pem
systemctl restart coturn
HOOK
chmod +x /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
/etc/letsencrypt/renewal-hooks/deploy/coturn.sh

if ! grep -q '^tls-listening-port' /etc/turnserver.conf; then
  cat >> /etc/turnserver.conf <<TLS
tls-listening-port=5349
cert=/etc/coturn/certs/fullchain.pem
pkey=/etc/coturn/certs/privkey.pem
TLS
fi
systemctl restart coturn; sleep 2
systemctl is-active coturn >/dev/null || rollback

# 3. nginx: сайт уходит на внутренний порт, на 443 встаёт разветвитель
if ! grep -q '127.0.0.1:8443' "$CONF"; then
  sed -i '/listen \[::\]:443/d' "$CONF"
  sed -i 's/listen 443 ssl.*/listen 127.0.0.1:8443 ssl proxy_protocol;/' "$CONF"
  sed -i '0,/client_max_body_size/s//set_real_ip_from 127.0.0.1;\n    real_ip_header proxy_protocol;\n    client_max_body_size/' "$CONF"
fi
cat > /etc/nginx/stream-turn.conf <<STREAM
stream {
    map \$ssl_preread_server_name \$backend {
        $NAME   127.0.0.1:5349;
        default 127.0.0.1:8444;
    }
    server {
        listen 443;
        listen [::]:443 ipv6only=on;
        ssl_preread on;
        proxy_pass \$backend;
    }
    server {
        listen 127.0.0.1:8444;
        proxy_pass 127.0.0.1:8443;
        proxy_protocol on;
    }
}
STREAM
grep -q stream-turn.conf /etc/nginx/nginx.conf || echo 'include /etc/nginx/stream-turn.conf;' >> /etc/nginx/nginx.conf
nginx -t || rollback
systemctl restart nginx || rollback
sleep 2

# 4. Проверка
echo
echo "=== Проверка ==="
H=$(curl -s https://de29.ru/healthz); echo "Прокси (ожидается ok): $H"
[ "$H" = "ok" ] || rollback
S=$(curl -s -o /dev/null -w '%{http_code}' https://de29.ru/auth/v1/health -H "apikey: sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15"); echo "Supabase через прокси (ожидается 200): $S"
echo | openssl s_client -connect 127.0.0.1:443 -servername $NAME 2>/dev/null | grep -q 'Verify return code: 0' && echo "TURN по 443: сертификат OK" || echo "TURN по 443: проверьте вручную"
echo "ГОТОВО"
