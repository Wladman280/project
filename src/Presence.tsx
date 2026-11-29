import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase";

export type PresenceRole = "student" | "teacher";
export type PresenceState = "online" | "offline" | "busy";
export type UserPresence = {
  user_id: string;
  role: PresenceRole;
  busy: boolean;
  last_seen: string;
};

const CHANNEL = "site-user-presence";

export function usePresence(userId?: string, role?: PresenceRole, busy = false, publish = true) {
  const [users, setUsers] = useState<Record<string, UserPresence>>({});

  useEffect(() => {
    if (!userId || !role) return;
    let alive = true;
    const channel = supabase.channel(CHANNEL, {
      config: { presence: { key: userId } },
    });

    const refresh = () => {
      if (!alive) return;
      const next: Record<string, UserPresence> = {};
      const state = channel.presenceState<UserPresence>();
      Object.entries(state).forEach(([key, entries]) => {
        const entry = entries[entries.length - 1];
        if (entry?.user_id) next[entry.user_id] = entry;
      });
      setUsers(next);
    };

    channel
      .on("presence", { event: "sync" }, refresh)
      .on("presence", { event: "join" }, refresh)
      .on("presence", { event: "leave" }, refresh)
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          if (publish) {
            const timestamp = new Date().toISOString();
            await channel.track({ user_id: userId, role, busy, last_seen: timestamp });
            await supabase.from("user_last_seen").upsert(
              { user_id: userId, last_seen: timestamp },
              { onConflict: "user_id" }
            );
          }
          refresh();
        }
      });

    const updatePresence = async () => {
      if (!publish) return;
      const timestamp = new Date().toISOString();
      await channel.track({ user_id: userId, role, busy, last_seen: timestamp });
      await supabase.from("user_last_seen").upsert(
        { user_id: userId, last_seen: timestamp },
        { onConflict: "user_id" }
      );
    };
    const timer = window.setInterval(updatePresence, 25000);
    const onVisible = () => {
      if (!document.hidden) updatePresence();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId, role, busy, publish]);

  const statusOf = (id: string, targetRole?: PresenceRole): PresenceState => {
    const record = users[id];
    if (!record) return "offline";
    if (targetRole === "teacher" && record.busy) return "busy";
    return "online";
  };
  return { users, statusOf };
}

export function lastSeenText(value?: string | null) {
  if (!value) return "Последнее посещение неизвестно";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Последнее посещение неизвестно";
  const delta = Math.max(0, Date.now() - date.getTime());
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return "Был(а) только что";
  if (minutes < 60) return `Был(а) ${minutes} мин. назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Был(а) ${hours} ч. назад`;
  if (date.toDateString() === new Date().toDateString()) {
    return `Был(а) сегодня в ${date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
  }
  return `Был(а) ${date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}`;
}

export function PresenceBadge({ status, lastSeen, showLastSeen = false }: {
  status: PresenceState; lastSeen?: string | null; showLastSeen?: boolean;
}) {
  const label = status === "busy" ? "Занят" : status === "online" ? "Онлайн" : "Офлайн";
  return (
    <span className={`presence-badge presence-${status}`} title={status === "offline" && showLastSeen ? lastSeenText(lastSeen) : label}>
      <span className="presence-dot" aria-hidden="true" />
      {label}
      {status === "offline" && showLastSeen && lastSeen && (
        <small className="presence-lastseen">{lastSeenText(lastSeen)}</small>
      )}
    </span>
  );
}
