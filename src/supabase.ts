import { createClient } from "@supabase/supabase-js";

// Адрес текущего production-деплоя Enzonic.
export const SUPABASE_URL =
  "https://supabase-proxy-d449f5e6.enzonic.dev";

// Вставь сюда прежний публичный publishable key Supabase.
// Не используй secret/service_role key.
export const SUPABASE_KEY = "ВСТАВЬ_СЮДА_ПРЕЖНИЙ_PUBLISHABLE_KEY";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
    global: {
      fetch: async (input, init) => {
        // Нормализуем строку, URL или Request в единый Request.
        const originalRequest = new Request(input, init);
        const originalUrl = new URL(originalRequest.url);

        // Сохраняем исходный путь и query-параметры Supabase.
        const originalPath =
          originalUrl.pathname + originalUrl.search;

        const proxyUrl = new URL("/api/proxy", SUPABASE_URL);
        proxyUrl.searchParams.set("path", originalPath);

        // Перенаправляем запрос через Enzonic, сохраняя метод,
        // заголовки и тело исходного запроса.
        const proxyRequest = new Request(
          proxyUrl.toString(),
          originalRequest
        );

        return fetch(proxyRequest);
      },
    },
  }
);
