import { createClient } from "@supabase/supabase-js";

// Production proxy hosted on Enzonic.
export const SUPABASE_URL =
  "https://supabase-proxy-d449f5e6.enzonic.dev";

// Supabase publishable key.
export const SUPABASE_KEY =
  "sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
    global: {
      fetch: async (input, init) => {
        // Support URL, string, and Request inputs from supabase-js.
        const originalRequest = new Request(input, init);
        const originalUrl = new URL(originalRequest.url);

        // Preserve the original Supabase path and query string.
        const originalPath =
          originalUrl.pathname + originalUrl.search;

        const proxyUrl = new URL("/api/proxy", SUPABASE_URL);
        proxyUrl.searchParams.set("path", originalPath);

        // Preserve method, headers, body, and other Request options.
        const proxyRequest = new Request(
          proxyUrl.toString(),
          originalRequest
        );

        return fetch(proxyRequest);
      },
    },
  }
);
