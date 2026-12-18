#!/usr/bin/env bash
# Установка прокси Supabase и TURN одной командой
set -u
curl -fsSL https://raw.githubusercontent.com/Wladman280/supabase-proxy/main/setup.sh | bash
curl -fsSL https://raw.githubusercontent.com/Wladman280/supabase-proxy/main/turn.sh | bash
