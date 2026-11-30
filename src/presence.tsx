import { useEffect, useRef, useState } from "react";
import { supabase, SUPABASE_KEY, SUPABASE_URL, proxyFetch } from "./supabase";

// Статусы «онлайн / офлайн / занят». База: 09_presence.sql

/** Как часто открытый сайт сообщает о себе */
const BEAT_TIME = 20000;
/** Как часто обновляются статусы на экране */
const LOAD_TIME = 10000;

type Status = "online" | "offline" | "busy";

type Presence = { status: Status; lastSeen: string | null };

/** null: статусы пока неизвестны или не загрузились */
export type People = Record<string, Presence> | null;

// Растущий номер, чтобы база не перепутала порядок запросов
let seq = 0;
const nextSeq = () => (seq = Math.max(seq + 1, Date.now()));

/**
 * Сообщает базе, что пользователь на сайте. Онлайн, пока страница на экране,
 * занят, пока идёт звонок (даже если вкладка свёрнута)
 */
export function usePresenceHeartbeat(
  userId: string,
  device: string,
  isBusy: () => boolean
) {
  const busy = isBusy();
  const busyRef = useRef(isBusy);
  busyRef.current = isBusy;
  const updateRef = useRef(() => {});

  useEffect(() => {
    let token = "";
    // true: база сейчас считает эту вкладку активной
    let shown = false;

    const send = (state: Status) => {
      if (!token) return;
      shown = state !== "offline";
      // keepalive: запрос дойдёт, даже если вкладку в этот момент закрывают
      proxyFetch(`${SUPABASE_URL}/rest/v1/rpc/presence_ping`, {
        method: "POST",
        keepalive: true,
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_device: device,
          p_state: state,
          p_seq: nextSeq(),
        }),
      }).catch(() => {});
    };

    const leave = () => {
      if (shown) send("offline");
    };
    const update = () => {
      if (busyRef.current()) send("busy");
      else if (!document.hidden) send("online");
      else leave();
    };
    updateRef.current = update;

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== userId) return;
      if (token === session.access_token) return;
      // Первый или обновлённый ключ входа: сразу сообщаем о себе
      token = session.access_token;
      update();
    });

    // Свёрнутый сайт без звонка молчит и время посещения не продлевает
    const timer = window.setInterval(update, BEAT_TIME);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pageshow", update);
    window.addEventListener("pagehide", leave);
    window.addEventListener("online", update);

    return () => {
      leave();
      updateRef.current = () => {};
      data.subscription.unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", update);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("online", update);
    };
  }, [userId, device]);

  // Начало и конец звонка передаются сразу
  useEffect(() => {
    updateRef.current();
  }, [busy]);
}

/** Событие «кто-то зашёл»: статусы на экране обновляются сразу */
export const PRESENCE_CHANGED = "presence-changed";

/** Статусы собеседников. enabled: показываются ли они сейчас на экране */
export function usePresence(enabled: boolean): People {
  const [people, setPeople] = useState<People>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let latest = 0;

    const load = async () => {
      if (document.hidden) return;
      const request = ++latest;
      const { data, error } = await supabase.rpc("presence_list");

      // Пока ждали ответ, мог начаться более новый запрос
      if (!active || request !== latest) return;

      // Лучше не показать статус, чем показать устаревший
      if (error) {
        console.warn("presence", error.message);
        setPeople(null);
        return;
      }

      const rows = (data ?? []) as {
        user_id: string;
        status: Status;
        last_seen: string | null;
      }[];
      setPeople(
        Object.fromEntries(
          rows.map((r) => [
            r.user_id,
            { status: r.status, lastSeen: r.last_seen },
          ])
        )
      );
    };

    load();
    const timer = window.setInterval(load, LOAD_TIME);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(PRESENCE_CHANGED, load);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener(PRESENCE_CHANGED, load);
    };
  }, [enabled]);

  return people;
}

/** «был(а) в сети 5 мин. назад», «… сегодня в 14:05» и так далее */
export function lastSeenText(value: string, now = new Date()) {
  const date = new Date(value);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  const start = "был(а) в сети ";
  if (minutes < 1) return start + "только что";
  if (minutes < 60) return start + minutes + " мин. назад";

  const time = date.toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day =
    date.toDateString() === now.toDateString()
      ? "сегодня"
      : date.toDateString() === yesterday.toDateString()
        ? "вчера"
        : date.toLocaleDateString("ru-RU", {
            day: "2-digit",
            month: "2-digit",
            year:
              date.getFullYear() === now.getFullYear() ? undefined : "numeric",
          });
  return `${start}${day} в ${time}`;
}

const LABELS: Record<Status, string> = {
  online: "Онлайн",
  offline: "Офлайн",
  busy: "Занят",
};

/** Точка и подпись статуса. Время посещения есть только у учеников */
export function PresenceBadge({
  people,
  userId,
}: {
  people: People;
  userId: string;
}) {
  if (!people || !userId) return null;
  const status = people[userId]?.status ?? "offline";
  const lastSeen = people[userId]?.lastSeen;

  return (
    <span className={`presence-badge presence-${status}`}>
      <span className="presence-dot" aria-hidden="true" />
      {LABELS[status]}
      {status === "offline" && lastSeen && (
        <span className="presence-lastseen">{lastSeenText(lastSeen)}</span>
      )}
    </span>
  );
}
