import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

export type PresenceRole = "student" | "teacher";
export type PresenceState = "online" | "offline" | "busy";
type PresenceRecord = { user_id: string; role: PresenceRole; busy: boolean; last_seen: string };
const CHANNEL_NAME = "presence:site-users-v1";
const HEARTBEAT_MS = 45_000;
const STALE_MS = 100_000;

/** Publishes presence when publish=true; otherwise only observes other users. */
export function usePresence(userId?: string, role?: PresenceRole, busy = false, publish = false) {
  const [records, setRecords] = useState<Record<string, PresenceRecord>>({});
  const [lastSeen, setLastSeen] = useState<Record<string, string>>({});
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    let mounted = true;
    const loadLastSeen = async () => {
      const { data, error } = await supabase.from("user_last_seen").select("user_id,last_seen");
      if (!mounted || error || !data) return;
      const map: Record<string, string> = {};
      for (const row of data as { user_id: string; last_seen: string }[]) map[row.user_id] = row.last_seen;
      setLastSeen(map);
    };
    loadLastSeen();
    const timer = window.setInterval(loadLastSeen, 60_000);
    const onVisible = () => { if (!document.hidden) loadLastSeen(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { mounted = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  useEffect(() => {
    if (!publish || !userId || !role) return;
    let mounted = true;
    let heartbeat: number | undefined;
    const channel = supabase.channel(CHANNEL_NAME, { config: { presence: { key: userId } } });
    channelRef.current = channel;

    const publishNow = async () => {
      if (!mounted) return;
      const stamp = new Date().toISOString();
      await channel.track({ user_id: userId, role, busy: role === "teacher" && busyRef.current, last_seen: stamp } satisfies PresenceRecord);
      // Persist the timestamp; RLS restricts writes to the authenticated user's own row.
      await supabase.from("user_last_seen").upsert({ user_id: userId, last_seen: stamp }, { onConflict: "user_id" });
    };
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void publishNow();
        heartbeat = window.setInterval(publishNow, HEARTBEAT_MS);
      }
    });
    return () => {
      mounted = false;
      if (heartbeat) window.clearInterval(heartbeat);
      if (channelRef.current === channel) channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [userId, role, publish]);

  // Update call-busy state without reconnecting the Presence channel.
  useEffect(() => {
    const channel = channelRef.current;
    if (!publish || !channel || !userId || !role) return;
    void channel.track({ user_id: userId, role, busy: role === "teacher" && busy, last_seen: new Date().toISOString() } satisfies PresenceRecord);
  }, [busy, publish, userId, role]);

  useEffect(() => {
    const channel = supabase.channel(CHANNEL_NAME);
    const sync = () => {
      const next: Record<string, PresenceRecord> = {};
      const state = channel.presenceState<PresenceRecord>();
      for (const [key, entries] of Object.entries(state)) {
        for (const entry of entries) {
          if (entry?.user_id) {
            // If a user has several tabs, prefer busy if any teacher tab is busy,
            // and keep the newest timestamp.
            const previous = next[entry.user_id];
            if (!previous || (entry.busy && !previous.busy) || Date.parse(entry.last_seen) > Date.parse(previous.last_seen)) {
              next[entry.user_id] = { ...entry, user_id: entry.user_id || key, busy: Boolean(previous?.busy || entry.busy) };
            }
          }
        }
      }
      setRecords(next);
    };
    channel.on("presence", { event: "sync" }, sync).on("presence", { event: "join" }, sync).on("presence", { event: "leave" }, sync);
    channel.subscribe((status) => { if (status === "SUBSCRIBED") sync(); });
    return () => { void supabase.removeChannel(channel); };
  }, []);

  const statusOf = (id: string, targetRole?: PresenceRole): PresenceState => {
    const record = records[id];
    if (!record || Date.now() - Date.parse(record.last_seen) > STALE_MS) return "offline";
    if (targetRole === "teacher" && record.role === "teacher" && record.busy) return "busy";
    return "online";
  };
  const lastSeenOf = (id: string) => records[id]?.last_seen ?? lastSeen[id] ?? null;
  return { records, lastSeen, statusOf, lastSeenOf };
}

export function lastSeenText(value?: string | null) {
  if (!value) return "Последнее посещение неизвестно";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Последнее посещение неизвестно";
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000));
  if (minutes < 1) return "Был(а) только что";
  if (minutes < 60) return `Был(а) ${minutes} мин. назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Был(а) ${hours} ч. назад`;
  if (date.toDateString() === new Date().toDateString()) return `Был(а) сегодня в ${date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
  return `Был(а) ${date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}`;
}

export function PresenceBadge({ status, lastSeen, showLastSeen = false }: { status: PresenceState; lastSeen?: string | null; showLastSeen?: boolean }) {
  const label = status === "busy" ? "Занят" : status === "online" ? "Онлайн" : "Офлайн";
  return <span className={`presence-badge presence-${status}`} title={status === "offline" && showLastSeen ? lastSeenText(lastSeen) : label}>
    <span className="presence-dot" aria-hidden="true" />{label}
    {status === "offline" && showLastSeen && lastSeen && <small className="presence-lastseen">{lastSeenText(lastSeen)}</small>}
  </span>;
}
