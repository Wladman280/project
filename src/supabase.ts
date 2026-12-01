import { createClient } from "@supabase/supabase-js";

const DIRECT_URL = "https://omkwugadkrgeojxppcwl.supabase.co";

// Свой прокси (nginx на сервере). Пропускает все запросы Supabase,
// включая WebSocket (Realtime), поэтому чат и звонки работают как обычно.
const PROXY_URL = "https://185-147-127-121.sslip.io";

export const SUPABASE_KEY = "sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15";

const FLAG = "sb_use_proxy";
const GUARD = "sb_switch_guard";

const store = {
  get(area: "local" | "session", key: string): string | null {
    try {
      return (area === "local" ? localStorage : sessionStorage).getItem(key);
    } catch {
      return null;
    }
  },
  set(area: "local" | "session", key: string, value: string | null) {
    try {
      const s = area === "local" ? localStorage : sessionStorage;
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
    } catch {
      // хранилище недоступно: работаем без запоминания
    }
  },
};

// Какой адрес использовать, запоминается в браузере.
// По умолчанию — прямой. Если он не открывается, переключаемся на прокси.
const useProxy = store.get("local", FLAG) === "1";

/** Адрес, на котором сейчас работает сайт (прямой или прокси). */
export const SUPABASE_URL = useProxy ? PROXY_URL : DIRECT_URL;

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    // Ключ сессии не зависит от адреса: вход сохраняется при переключении.
    storageKey: "sb-omkwugadkrgeojxppcwl-auth-token",
  },
});

/** Достучался ли браузер до адреса (любой HTTP-ответ — да, ошибка сети — нет). */
async function reachable(base: string, ms = 4000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), ms);
  try {
    await fetch(`${base}/auth/v1/health`, {
      headers: { apikey: SUPABASE_KEY },
      signal: ctrl.signal,
      cache: "no-store",
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Один раз проверяем связь и при необходимости переключаемся на другой адрес. */
async function chooseRoute() {
  const current = useProxy ? PROXY_URL : DIRECT_URL;
  if (await reachable(current)) return;

  const other = useProxy ? DIRECT_URL : PROXY_URL;
  if (!(await reachable(other))) return; // не работает ни то, ни другое

  // Защита от бесконечной перезагрузки
  if (store.get("session", GUARD)) return;
  store.set("session", GUARD, "1");
  store.set("local", FLAG, useProxy ? null : "1");
  window.location.reload();
}

if (typeof window !== "undefined") {
  void chooseRoute();
}
