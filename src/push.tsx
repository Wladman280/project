import { useEffect, useRef, useState, type CSSProperties } from "react";
import { supabase } from "./supabase";
import StudentArrivals from "./arrivals";

// Пуш-уведомления о звонках и сообщениях. База: 12_push.sql,
// отправка: функция «push» в Supabase, показ: public/sw.js

type PushEvent =
  | { kind: "call"; callId: string }
  | { kind: "message" | "group"; id: number };

type Reply = { publicKey?: string; sent?: number; failed?: number[] };

const ask = async (body: object): Promise<Reply> => {
  const { data, error } = await supabase.functions.invoke("push", { body });
  if (!error) return data as Reply;
  // Подробности ошибки лежат в ответе функции
  const response = (error as { context?: Response }).context;
  const details = await response?.json?.().catch(() => null);
  throw new Error(details?.error ?? details?.message ?? error.message);
};

/** Уведомить собеседника. Если уведомления не настроены, ничего не будет */
export const notify = (event: PushEvent) => {
  ask(event).catch((error) => console.warn("push", error));
};

const supported = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

const apple = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Открыт со значка на экране «Домой» */
const fromHomeScreen = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const decode = (text: string) =>
  Uint8Array.from(
    atob(text.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0)
  );

/**
 * Красный кружок с числом на значке сайта. Число сохраняется там же,
 * где его читает public/sw.js, чтобы продолжить счёт при закрытом сайте
 */
const setBadge = async (count: number) => {
  const badge = navigator as Navigator & {
    setAppBadge?: (count: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  const done = count ? badge.setAppBadge?.(count) : badge.clearAppBadge?.();
  // Без разрешения на уведомления кружка не будет, это не ошибка
  done?.catch(() => {});
  try {
    const cache = await caches.open("badge");
    await cache.put("badge-count", new Response(String(count)));
  } catch {
    // Тогда счёт при закрытом сайте начнётся с нуля
  }
};

/** Показывает на значке число непрочитанных сообщений */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => {
    // В свёрнутом виде кружком управляет sw.js, иначе счёт удвоится
    const show = () => {
      if (document.visibilityState === "visible") setBadge(count);
    };
    show();
    document.addEventListener("visibilitychange", show);
    return () => document.removeEventListener("visibilitychange", show);
  }, [count]);

  return null;
}

const dropDevice = async () => {
  await setBadge(0);
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager?.getSubscription();
  await subscription?.unsubscribe();
};

// После выхода из аккаунта это устройство не получает уведомления
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT") dropDevice().catch(() => {});
});

/** Запоминает в базе, что это устройство принадлежит вошедшему */
const save = async (subscription: PushSubscription) => {
  const { keys } = subscription.toJSON();
  const { error } = await supabase.rpc("push_save", {
    p_endpoint: subscription.endpoint,
    p_p256dh: keys?.p256dh,
    p_auth: keys?.auth,
  });
  if (error) throw new Error(error.message);
};

type State =
  | "loading"
  | "install"
  | "unsupported"
  | "denied"
  | "off"
  | "on"
  | "failed";

const text = (error: unknown) => (error as Error).message || String(error);

/** Включение уведомлений на этом устройстве */
export default function PushSettings({ showArrivals = false }: { showArrivals?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  const ready = useRef<{
    registration: ServiceWorkerRegistration;
    key: ReturnType<typeof decode>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const show = (next: State) => {
      if (active) setState(next);
    };

    const prepare = async () => {
      if (apple() && !fromHomeScreen()) return show("install");
      if (!supported()) return show("unsupported");

      await navigator.serviceWorker.register("sw.js");
      const registration = await navigator.serviceWorker.ready;
      if (Notification.permission === "denied") return show("denied");

      // Ключ берём заранее: по нажатию разрешение спрашивается сразу
      const key = decode((await ask({ kind: "key" })).publicKey ?? "");
      ready.current = { registration, key };

      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return show("off");

      const used = subscription.options?.applicationServerKey;
      if (used && new Uint8Array(used).join() !== key.join()) {
        await subscription.unsubscribe();
        return show("off");
      }
      await save(subscription);
      show("on");
    };

    prepare().catch((error) => {
      if (!active) return;
      setMessage(text(error));
      setState("failed");
    });

    return () => {
      active = false;
    };
  }, [attempt]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      if (supported() && Notification.permission === "denied") {
        setState("denied");
      } else {
        setMessage("Не получилось: " + text(error));
      }
    }
    setBusy(false);
  };

  const enable = () =>
    run(async () => {
      const { registration, key } = ready.current!;
      // iPhone показывает вопрос только сразу после нажатия
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      await save(subscription);
      setState("on");
    });

  const disable = () =>
    run(async () => {
      const subscription =
        await ready.current!.registration.pushManager.getSubscription();
      if (subscription) {
        await supabase.rpc("push_remove", {
          p_endpoint: subscription.endpoint,
        });
        await subscription.unsubscribe();
      }
      setState("off");
    });

  const test = () =>
    run(async () => {
      const { sent, failed } = await ask({ kind: "test" });
      setMessage(
        sent
          ? "Отправлено. Уведомление появится через несколько секунд."
          : failed?.length
            ? `Служба уведомлений ответила ошибкой ${failed.join(", ")}.`
            : "Этого устройства нет в списке. Отключите и включите заново."
      );
    });

  if (state === "loading") return null;

  return (
    <div style={styles.box}>
      {state === "off" && (
        <>
          <button
            type="button"
            style={styles.main}
            disabled={busy}
            onClick={enable}
          >
            🔔 Включить уведомления
          </button>
          <span>О звонках и сообщениях, даже когда сайт закрыт.</span>
        </>
      )}

      {state === "on" && (
        <>
          <span style={styles.line}>
            ✅ Уведомления на этом устройстве включены
          </span>
          <button
            type="button"
            style={styles.button}
            disabled={busy}
            onClick={test}
          >
            Проверить
          </button>
          <button
            type="button"
            style={styles.button}
            disabled={busy}
            onClick={disable}
          >
            Отключить
          </button>
        </>
      )}

      {state === "install" && (
        <span>
          Чтобы получать уведомления на iPhone: в Safari нажмите «Поделиться» →
          «На экран „Домой“», откройте сайт с нового значка, войдите и нажмите
          «Включить уведомления».
        </span>
      )}

      {state === "denied" && (
        <span>
          Уведомления запрещены. Разрешите их для этого сайта в настройках
          телефона или браузера и откройте сайт заново.
        </span>
      )}

      {state === "unsupported" && (
        <span>Этот браузер не умеет получать уведомления.</span>
      )}

      {state === "failed" && (
        <>
          <span style={styles.line}>Уведомления пока не работают.</span>
          <button
            type="button"
            style={styles.button}
            onClick={() => {
              setMessage("");
              setState("loading");
              setAttempt((n) => n + 1);
            }}
          >
            Повторить
          </button>
        </>
      )}

      {message && (
        <small style={styles.line} role="status">
          {message}
        </small>
      )}
      {showArrivals && <div style={{ flexBasis: "100%" }}><StudentArrivals /></div>}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  box: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    margin: "12px 0",
    padding: 10,
    fontSize: 13,
    border: "1px solid rgba(128, 128, 128, 0.4)",
    borderRadius: 8,
  },
  line: { flexBasis: "100%", overflowWrap: "anywhere" },
  main: {
    padding: "11px 14px",
    fontSize: 15,
    fontWeight: 700,
    color: "#111720",
    background: "#c9a45c",
    border: 0,
    borderRadius: 8,
  },
  button: {
    padding: "8px 12px",
    fontSize: 13,
    color: "inherit",
    background: "transparent",
    border: "1px solid rgba(128, 128, 128, 0.6)",
    borderRadius: 8,
  },
};
