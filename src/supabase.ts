import { createClient } from "@supabase/supabase-js";

// НАСТОЯЩИЙ адрес Supabase. Оставляем его в createClient, чтобы:
//  - Realtime (WebSocket) и getPublicUrl() строились от настоящего адреса,
//  - в кастомном fetch видеть исходный путь /auth/v1/..., /rest/v1/... .
export const SUPABASE_URL = "https://omkwugadkrgeojxppcwl.supabase.co";

// Адрес прокси (serverless-функция на Enzonic).
export const PROXY_URL = "https://supabase-proxy-d449f5e6.enzonic.dev";

export const SUPABASE_KEY = "sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15";

/** Переписывает запрос к Supabase в запрос к прокси. */
export const proxyFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  // Не наш хост (например, чужой URL) — отправляем как есть.
  if (url.origin !== SUPABASE_URL) return fetch(request);

  const proxyUrl = new URL("/api/proxy", PROXY_URL);
  proxyUrl.searchParams.set("path", url.pathname + url.search);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  return fetch(proxyUrl.toString(), {
    method: request.method,
    headers: request.headers,
    body,
    keepalive: request.keepalive,
    signal: request.signal,
    mode: "cors",
    // Куки на прокси не нужны: авторизация идёт заголовком Authorization.
    credentials: "omit",
  });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  global: { fetch: proxyFetch },
});
