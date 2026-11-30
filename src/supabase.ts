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
        // Normalize string, URL, and Request inputs.
        const originalRequest = new Request(input, init);
        const originalUrl = new URL(originalRequest.url);

        // Preserve the original Supabase path and query string.
        const originalPath =
          originalUrl.pathname + originalUrl.search;

        const proxyUrl = new URL("/api/proxy", SUPABASE_URL);
        proxyUrl.searchParams.set("path", originalPath);

        // Buffer the body before uploading. This avoids browser
        // errors when streaming request bodies through another Request.
        let body: ArrayBuffer | undefined;

        if (
          originalRequest.method !== "GET" &&
          originalRequest.method !== "HEAD"
        ) {
          body = await originalRequest.arrayBuffer();
        }

        return fetch(proxyUrl.toString(), {
          method: originalRequest.method,
          headers: new Headers(originalRequest.headers),
          body,
          credentials: originalRequest.credentials,
          cache: originalRequest.cache,
          redirect: originalRequest.redirect,
          referrerPolicy: originalRequest.referrerPolicy,
          integrity: originalRequest.integrity,
          keepalive: originalRequest.keepalive,
          signal: originalRequest.signal,
          mode: "cors",
        });
      },
    },
  }
);
