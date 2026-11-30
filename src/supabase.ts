
import { createClient } from "@supabase/supabase-js";
export const SUPABASE_URL = "https://supabase-proxy-d449f5e6.enzonic.dev";

export const SUPABASE_KEY = "ТВОЙ_ПРЕЖНИЙ_ПУБЛИЧНЫЙ_КЛЮЧ";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
    global: {
      fetch: (url, options) => {
        const original = new URL(String(url));
        const path = original.pathname + original.search;

        const proxyUrl =
          `${SUPABASE_URL}/api/proxy?path=${encodeURIComponent(path)}`;

        return fetch(proxyUrl, options);
      },
    },
  }
);
