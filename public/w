#!/usr/bin/env bash
# Проверка чата (WebSocket) через прокси. Запуск:
#   curl -s https://wladman280.github.io/project/w | bash
KEY=sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15
for H in de29.ru; do
  echo "== $H"
  R=$(curl -s -m 8 -i -N \
    -H "Connection: Upgrade" -H "Upgrade: websocket" \
    -H "Origin: https://wladman280.github.io" -H "Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: x3JJHMbDL1EzLkh9GBhXDw==" \
    "https://$H/realtime/v1/websocket?apikey=$KEY&vsn=2.0.0" 2>&1 | head -n 1)
  echo "Ответ: ${R:-нет ответа}"
  case "$R" in *101*) echo "ЧАТ ЧЕРЕЗ ПРОКСИ: РАБОТАЕТ";; *) echo "ЧАТ ЧЕРЕЗ ПРОКСИ: ПРОБЛЕМА";; esac
done
echo "--- последние ошибки nginx:"
tail -n 3 /var/log/nginx/error.log
