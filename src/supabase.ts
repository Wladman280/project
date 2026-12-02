import { createClient } from "@supabase/supabase-js";

const DIRECT_URL = "https://omkwugadkrgeojxppcwl.supabase.co";

// Свои прокси (nginx на серверах). Пропускают все запросы Supabase,
// включая WebSocket (Realtime), поэтому чат и звонки работают как обычно.
const PROXIES = [
  "https://de29.ru", // Москва, свой домен (основной)
  "https://191-44-62-231.sslip.io", // Москва (запасной адрес)
];

// Порядок: сначала прямой адрес, затем прокси.
export const ROUTES = [DIRECT_URL, ...PROXIES];

export const SUPABASE_KEY = "sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15";

const ROUTE_KEY = "sb_route";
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

// Какой адрес использовать, запоминается в браузере (номер в списке ROUTES).
// По умолчанию — прямой. Если он не открывается, переключаемся на прокси.
const savedRoute = Number(store.get("local", ROUTE_KEY));
const routeIndex =
  Number.isInteger(savedRoute) && savedRoute >= 0 && savedRoute < ROUTES.length
    ? savedRoute
    : 0;

/** Адрес, на котором сейчас работает сайт (прямой или один из прокси). */
export const SUPABASE_URL = ROUTES[routeIndex];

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
  if (await reachable(ROUTES[routeIndex])) return;

  for (let i = 0; i < ROUTES.length; i++) {
    if (i === routeIndex) continue;
    if (!(await reachable(ROUTES[i]))) continue;

    // Защита от бесконечной перезагрузки
    if (store.get("session", GUARD)) return;
    store.set("session", GUARD, "1");
    store.set("local", ROUTE_KEY, String(i));
    window.location.reload();
    return;
  }
  // не работает ни один адрес: остаёмся как есть
}

if (typeof window !== "undefined") {
  void chooseRoute();
}

/** Забыть запомненный адрес и начать проверку заново (для страницы ?diag). */
export function resetRoute() {
  store.set("local", ROUTE_KEY, null);
  store.set("session", GUARD, null);
}
