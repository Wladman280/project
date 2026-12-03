#!/usr/bin/env bash
# Копия сайта на своём сервере: https://de29.ru/ (рядом с прокси Supabase).
# Запуск:  curl -s https://wladman280.github.io/project/s | bash
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Нужен root"; exit 1; }
CONF=/etc/nginx/sites-available/supabase-proxy
[ -f "$CONF" ] || { echo "Сначала поставьте прокси (команда d)"; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get -o DPkg::Lock::Timeout=600 install -y git rsync

# Забираем готовую сборку (ветка mirror собирается GitHub автоматически)
if [ -d /opt/site-repo/.git ]; then
  git -C /opt/site-repo fetch --depth 1 origin mirror
  git -C /opt/site-repo reset --hard FETCH_HEAD
else
  git clone --depth 1 -b mirror https://github.com/Wladman280/project.git /opt/site-repo
fi

cat > /usr/local/bin/site-update <<'UPD'
#!/usr/bin/env bash
set -e
git -C /opt/site-repo fetch --depth 1 -q origin mirror
git -C /opt/site-repo reset -q --hard FETCH_HEAD
mkdir -p /var/www/site
rsync -a --delete --exclude .git /opt/site-repo/ /var/www/site/
UPD
chmod +x /usr/local/bin/site-update
site-update

# Обновляется само каждые 2 минуты после пуша на GitHub
echo '*/2 * * * * root /usr/local/bin/site-update >/dev/null 2>&1' > /etc/cron.d/site-update

cat > /etc/nginx/site-locations.conf <<'LOC'
gzip on;
gzip_types text/css application/javascript application/json image/svg+xml text/plain application/manifest+json;
location /assets/ {
    root /var/www/site;
    expires 1y;
    add_header Cache-Control "public, immutable";
}
location / {
    root /var/www/site;
    index index.html;
    try_files $uri $uri/ /index.html;
    add_header Cache-Control "no-cache";
}
LOC

# заменяем «404 на всё остальное» на раздачу сайта
if grep -q 'location / { return 404; }' "$CONF"; then
  sed -i 's|location / { return 404; }|include /etc/nginx/site-locations.conf;|' "$CONF"
fi
nginx -t
systemctl reload nginx

echo
echo "=== Проверка ==="
curl -s -o /dev/null -w "Главная (ожидается 200): %{http_code}\n" https://de29.ru/ || true
curl -fsS https://de29.ru/healthz || true
echo "ГОТОВО. Откройте https://de29.ru/"
