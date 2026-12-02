import { useEffect, useState } from "react";
import { ROUTES, SUPABASE_KEY, SUPABASE_URL, resetRoute } from "./supabase";

type Row = { name: string; text: string; ok: boolean | null };

const host = (u: string) => u.replace("https://", "");

async function testHttp(base: string): Promise<Row> {
  const name = "HTTPS " + host(base);
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 7000);
  const t0 = performance.now();
  try {
    const r = await fetch(`${base}/auth/v1/health`, {
      headers: { apikey: SUPABASE_KEY },
      signal: ctrl.signal,
      cache: "no-store",
    });
    const ms = Math.round(performance.now() - t0);
    return { name, ok: r.ok, text: `ответ ${r.status}, ${ms} мс` };
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    const why = ctrl.signal.aborted ? "нет ответа за 7 с" : String(e);
    return { name, ok: false, text: `ошибка: ${why} (${ms} мс)` };
  } finally {
    window.clearTimeout(timer);
  }
}

function testWs(base: string): Promise<Row> {
  const name = "Чат (WebSocket) " + host(base);
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const finish = (ok: boolean, text: string) => {
      if (done) return;
      done = true;
      try {
        ws.close();
      } catch {
        // ничего
      }
      window.clearTimeout(timer);
      resolve({ name, ok, text });
    };
    let ws: WebSocket;
    try {
      ws = new WebSocket(
        base.replace("https://", "wss://") +
          `/realtime/v1/websocket?apikey=${SUPABASE_KEY}&vsn=2.0.0`
      );
    } catch (e) {
      resolve({ name, ok: false, text: "ошибка: " + String(e) });
      return;
    }
    const timer = window.setTimeout(
      () => finish(false, "нет соединения за 7 с"),
      7000
    );
    ws.onopen = () =>
      finish(true, `открылся, ${Math.round(performance.now() - t0)} мс`);
    ws.onerror = () =>
      finish(false, `ошибка соединения (${Math.round(performance.now() - t0)} мс)`);
  });
}

/** Страница проверки связи: открывается по адресу с ?diag=1 */
export default function Diag() {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Row[] = [];
      for (const base of ROUTES) {
        out.push(await testHttp(base));
        if (alive) setRows([...out]);
      }
      for (const base of [ROUTES[0], ROUTES[1]]) {
        out.push(await testWs(base));
        if (alive) setRows([...out]);
      }
      if (alive) {
        setRows([...out]);
        setRunning(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  let storage = "работает";
  try {
    localStorage.setItem("diag", "1");
    localStorage.removeItem("diag");
  } catch {
    storage = "НЕ работает (приватный режим или мини-приложение)";
  }

  return (
    <div style={{ padding: 16, fontFamily: "system-ui", color: "#eee", background: "#111", minHeight: "100vh", lineHeight: 1.5 }}>
      <h2>Проверка связи</h2>
      <p>Сайт сейчас работает через: <b>{host(SUPABASE_URL)}</b></p>
      <p>Память браузера: {storage}</p>
      <p>Интернет: {navigator.onLine ? "есть" : "нет"}</p>
      <hr />
      {rows.map((r) => (
        <p key={r.name}>
          {r.ok ? "✅" : "❌"} {r.name}: {r.text}
        </p>
      ))}
      {running && <p>Проверяем…</p>}
      <hr />
      <p style={{ fontSize: 12, opacity: 0.7 }}>{navigator.userAgent}</p>
      <button
        onClick={() => {
          resetRoute();
          window.location.href = window.location.pathname;
        }}
        style={{ padding: "10px 14px", fontSize: 16 }}
      >
        Сбросить и открыть сайт
      </button>
      <p>Пришлите скриншот этого экрана.</p>
    </div>
  );
}
